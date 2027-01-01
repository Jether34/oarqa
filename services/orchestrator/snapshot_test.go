package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

func TestPGliteSnapshotDetectsRowsAndSchema(t *testing.T) {
	repo, err := filepath.Abs("../..")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	server := &Server{repo: repo}
	if err := server.buildDemo(ctx); err != nil {
		t.Fatalf("build demo backend: %v", err)
	}
	workDir, err := os.MkdirTemp("", "verifyplane-snapshot-test-")
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(workDir)
	dbPort, err := availablePort()
	if err != nil {
		t.Fatal(err)
	}
	apiPort, err := availablePort()
	if err != nil {
		t.Fatal(err)
	}
	schema := "run_snapshot_test"
	backend, err := startChild(repo, "node", []string{filepath.Join("examples", "fintech-demo-app", "dist", "server.js")}, []string{
		"PGLITE_DATA_DIR=" + filepath.Join(workDir, "pgdata"),
		"DB_SCHEMA=" + schema,
		fmt.Sprintf("PGPORT=%d", dbPort),
		fmt.Sprintf("PORT=%d", apiPort),
		"BIND_HOST=127.0.0.1",
	})
	if err != nil {
		t.Fatal(err)
	}
	defer backend.stop()
	apiURL := fmt.Sprintf("http://127.0.0.1:%d", apiPort)
	if err := waitForHTTP(ctx, backend, apiURL+"/api/health"); err != nil {
		t.Fatalf("wait for PGlite backend: %v", err)
	}
	databaseURL := fmt.Sprintf("postgres://postgres:postgres@127.0.0.1:%d/postgres?sslmode=disable", dbPort)
	before, err := snapshot(ctx, databaseURL, schema)
	if err != nil {
		t.Fatalf("pre-run snapshot: %v", err)
	}
	for _, key := range []string{"__schema__", "__constraints__", "__indexes__"} {
		if _, ok := before[key]; !ok {
			t.Fatalf("snapshot omitted %s metadata", key)
		}
	}
	pool, err := newDBPool(ctx, databaseURL)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := pool.Exec(ctx, `INSERT INTO `+schema+`.webhook_events(event_id) VALUES('snapshot-event')`); err != nil {
		t.Fatalf("insert event fixture: %v", err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO `+schema+`.ledger_entries(event_id,account,debit,credit) VALUES('snapshot-event','customer',500,0),('snapshot-event','cash',0,500)`); err != nil {
		t.Fatalf("insert ledger fixture: %v", err)
	}
	afterRows, err := snapshot(ctx, databaseURL, schema)
	if err != nil {
		t.Fatalf("post-run row snapshot: %v", err)
	}
	rowDiff := diff(before, afterRows)
	if rowDiff["inserted"] != 3 || rowDiff["deleted"] != 0 {
		t.Fatalf("unexpected row diff: %#v", rowDiff)
	}
	marker := pgx.Identifier{schema, "snapshot_marker"}.Sanitize()
	if _, err := pool.Exec(ctx, fmt.Sprintf("CREATE TABLE %s (id integer)", marker)); err != nil {
		t.Fatalf("add schema fixture: %v", err)
	}
	afterSchema, err := snapshot(ctx, databaseURL, schema)
	if err != nil {
		t.Fatalf("post-run schema snapshot: %v", err)
	}
	schemaDiff := diff(afterRows, afterSchema)
	if schemaDiff["inserted"] != 1 {
		t.Fatalf("schema diff omitted new column/table: %#v", schemaDiff)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf("DROP TABLE %s", marker)); err != nil {
		t.Fatalf("remove schema fixture: %v", err)
	}
}
