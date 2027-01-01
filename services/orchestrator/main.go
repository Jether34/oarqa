package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const maxCapturedOutput = 32 * 1024

var runIDPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,54}$`)
var passedCount = regexp.MustCompile(`(?m)^\s*(\d+)\s+passed\b`)
var failedCount = regexp.MustCompile(`(?m)^\s*(\d+)\s+failed\b`)
var skippedCount = regexp.MustCompile(`(?m)^\s*(\d+)\s+skipped\b`)

type checkCounts struct {
	Passed  int `json:"passed"`
	Failed  int `json:"failed"`
	Skipped int `json:"skipped"`
}

type Run struct {
	ID         string         `json:"run_id"`
	Status     string         `json:"status"`
	Started    time.Time      `json:"started_at"`
	FinishedAt *time.Time     `json:"finished_at,omitempty"`
	Repository string         `json:"repository,omitempty"`
	CommitSHA  string         `json:"commit_sha,omitempty"`
	Profile    string         `json:"profile,omitempty"`
	DBSchema   string         `json:"db_schema,omitempty"`
	Mode       string         `json:"mode,omitempty"`
	APIURL     string         `json:"api_url,omitempty"`
	WebURL     string         `json:"web_url,omitempty"`
	Diff       map[string]any `json:"diff,omitempty"`
	Error      string         `json:"error,omitempty"`
	Checks     checkCounts    `json:"checks"`
	Receipt    map[string]any `json:"receipt,omitempty"`
	runtimeDir string
}

type startRequest struct {
	Repository string `json:"repository"`
	CommitSHA  string `json:"commit_sha"`
	Profile    string `json:"profile"`
}

type Server struct {
	mu           sync.RWMutex
	dbMu         sync.Mutex
	runMu        sync.Mutex
	runs         map[string]*Run
	pool         *pgxpool.Pool
	dbReady      bool
	receiptKey   []byte
	receiptKeyID string
	mode         string
	compose      string
	repo         string
	dbURL        string
}

func (s *Server) respond(w http.ResponseWriter, value any, status int) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func allowedCORSOrigin(origin, configured string) string {
	if origin == "" {
		return ""
	}
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" || parsed.User != nil || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return ""
	}
	normalized := parsed.Scheme + "://" + parsed.Host
	for _, item := range strings.Split(configured, ",") {
		if strings.TrimSpace(item) == normalized {
			return normalized
		}
	}
	if parsed.Scheme == "http" && parsed.Hostname() == "localhost" && parsed.Port() == "3003" {
		return normalized
	}
	if parsed.Scheme == "https" && strings.HasSuffix(parsed.Hostname(), ".pages.dev") {
		return normalized
	}
	return ""
}

func corsMiddleware(next http.Handler, configured string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		allowed := allowedCORSOrigin(origin, configured)
		if allowed != "" {
			w.Header().Set("Access-Control-Allow-Origin", allowed)
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		}
		if r.Method == http.MethodOptions {
			if origin != "" && allowed == "" {
				http.Error(w, "origin not allowed", http.StatusForbidden)
				return
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) start(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		s.listRuns(w, r)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "POST required", http.StatusMethodNotAllowed)
		return
	}
	id := strings.TrimSpace(r.URL.Query().Get("run_id"))
	if !runIDPattern.MatchString(id) {
		http.Error(w, "invalid run_id", http.StatusBadRequest)
		return
	}
	var request startRequest
	if r.ContentLength > 0 {
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16*1024)).Decode(&request); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
	}
	if request.Repository == "" || !strings.Contains(request.Repository, "/") || request.CommitSHA == "" || request.Profile == "" {
		http.Error(w, "repository, commit_sha, and profile are required", http.StatusBadRequest)
		return
	}

	s.mu.Lock()
	if current, ok := s.runs[id]; ok {
		copyRun := *current
		s.mu.Unlock()
		s.respond(w, &copyRun, http.StatusOK)
		return
	}
	created := &Run{ID: id, Status: "queued", Started: time.Now().UTC(), Repository: request.Repository, CommitSHA: request.CommitSHA, Profile: request.Profile}
	s.runs[id] = created
	copyRun := *created
	s.mu.Unlock()
	go s.execute(id)
	s.respond(w, &copyRun, http.StatusAccepted)
}

func (s *Server) get(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "GET required", http.StatusMethodNotAllowed)
		return
	}
	id := strings.TrimPrefix(r.URL.Path, "/runs/")
	if strings.HasSuffix(id, "/receipt") {
		id = strings.TrimSuffix(id, "/receipt")
	}
	s.mu.RLock()
	current := s.runs[id]
	if current == nil {
		s.mu.RUnlock()
		http.NotFound(w, r)
		return
	}
	copyRun := *current
	s.mu.RUnlock()
	if copyRun.FinishedAt != nil {
		copyRun.Receipt = s.signedReceipt(copyRun)
	}
	s.respond(w, &copyRun, http.StatusOK)
}

func (s *Server) listRuns(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	if _, _, err := s.sessionUser(ctx, r); err != nil {
		status := http.StatusUnauthorized
		if !errors.Is(err, pgx.ErrNoRows) {
			status = http.StatusServiceUnavailable
		}
		s.respond(w, map[string]string{"error": "not authenticated"}, status)
		return
	}
	s.mu.RLock()
	runs := make([]Run, 0, len(s.runs))
	for _, run := range s.runs {
		copyRun := *run
		if copyRun.FinishedAt != nil {
			copyRun.Receipt = s.signedReceipt(copyRun)
		}
		runs = append(runs, copyRun)
	}
	s.mu.RUnlock()
	sort.Slice(runs, func(i, j int) bool { return runs[i].Started.After(runs[j].Started) })
	if len(runs) > 25 {
		runs = runs[:25]
	}
	s.respond(w, map[string]any{"runs": runs}, http.StatusOK)
}

func (s *Server) signedReceipt(run Run) map[string]any {
	if run.FinishedAt == nil || run.CommitSHA == "" || run.Repository == "" || run.Profile == "" {
		return nil
	}
	status := run.Status
	if status != "passed" && status != "failed" && status != "error" {
		return nil
	}
	checks := map[string]any{"passed": run.Checks.Passed, "failed": run.Checks.Failed, "skipped": run.Checks.Skipped}
	createdAt := run.FinishedAt.UTC().Format(time.RFC3339Nano)
	artifact := canonicalJSON(map[string]any{"run_id": run.ID, "status": status, "repository": run.Repository, "commit_sha": run.CommitSHA, "profile": run.Profile, "checks": checks, "error": run.Error, "diff": run.Diff})
	digest := sha256.Sum256(artifact)
	body := map[string]any{"schema_version": "verifyplane.receipt/v1", "receipt_id": "rcpt_" + run.ID, "run_id": run.ID, "repository": run.Repository, "commit_sha": run.CommitSHA, "profile": run.Profile, "status": status, "checks": checks, "created_at": createdAt, "artifact_digest": hex.EncodeToString(digest[:])}
	canonical := canonicalJSON(body)
	mac := hmac.New(sha256.New, s.receiptKey)
	_, _ = mac.Write(canonical)
	receipt := make(map[string]any, len(body)+1)
	for key, value := range body {
		receipt[key] = value
	}
	receipt["signature"] = map[string]any{"algorithm": "HMAC-SHA256", "key_id": s.receiptKeyID, "value": base64.RawURLEncoding.EncodeToString(mac.Sum(nil))}
	return receipt
}

func canonicalJSON(value any) []byte {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return nil
	}
	return bytes.TrimSuffix(buffer.Bytes(), []byte("\n"))
}

func (s *Server) setRun(id, status, failure string, databaseDiff map[string]any, schema string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	run := s.runs[id]
	run.Status, run.Error, run.Diff = status, failure, databaseDiff
	if status == "passed" || status == "failed" || status == "error" {
		finished := time.Now().UTC()
		run.FinishedAt = &finished
	}
	if schema != "" {
		run.DBSchema = schema
	}
}

func (s *Server) execute(id string) {
	s.runMu.Lock()
	defer s.runMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()

	s.mu.RLock()
	run := *s.runs[id]
	s.mu.RUnlock()
	mode := s.mode
	if mode == "auto" {
		mode = "native"
		probeCtx, probeCancel := context.WithTimeout(ctx, 3*time.Second)
		if exec.CommandContext(probeCtx, "docker", "info").Run() == nil {
			mode = "docker"
		}
		probeCancel()
	}
	if mode == "docker" {
		s.executeDocker(ctx, run)
		return
	}
	s.executeNative(ctx, run)
}

func (s *Server) executeDocker(ctx context.Context, run Run) {
	project := "vp_" + run.ID
	composeDir := filepath.Dir(s.compose)
	compose := func(args ...string) *exec.Cmd {
		return exec.CommandContext(ctx, "docker", append([]string{"compose", "-f", s.compose, "-p", project}, args...)...)
	}
	up := compose("up", "-d", "--build", "--wait", "--wait-timeout", "60")
	up.Dir = composeDir
	if output, err := up.CombinedOutput(); err != nil {
		s.setRun(run.ID, "error", fmt.Sprintf("compose up: %v: %s", err, output), nil, "public")
		return
	}
	defer func() {
		down := compose("down", "-v")
		down.Dir = composeDir
		if output, err := down.CombinedOutput(); err != nil {
			s.setRun(run.ID, "error", fmt.Sprintf("compose down: %v: %s", err, output), nil, "public")
		}
	}()
	apiURL, webURL := "http://127.0.0.1:3001", "http://127.0.0.1:3000"
	s.mu.Lock()
	s.runs[run.ID].Mode, s.runs[run.ID].APIURL, s.runs[run.ID].WebURL = "docker", apiURL, webURL
	s.mu.Unlock()
	s.executeChecks(ctx, run, s.dbURL, "public", apiURL, webURL)
}

func (s *Server) executeNative(ctx context.Context, run Run) {
	workDir, err := os.MkdirTemp("", "verifyplane-"+run.ID+"-")
	if err != nil {
		s.setRun(run.ID, "error", "create isolated run directory: "+err.Error(), nil, "")
		return
	}
	defer os.RemoveAll(workDir)
	s.mu.Lock()
	s.runs[run.ID].runtimeDir = workDir
	s.runs[run.ID].Mode = "native"
	s.mu.Unlock()

	apiPort, err := availablePort()
	if err != nil {
		s.setRun(run.ID, "error", "reserve API port: "+err.Error(), nil, "")
		return
	}
	webPort, err := availablePort()
	if err != nil {
		s.setRun(run.ID, "error", "reserve frontend port: "+err.Error(), nil, "")
		return
	}
	dbPort, err := availablePort()
	if err != nil {
		s.setRun(run.ID, "error", "reserve database port: "+err.Error(), nil, "")
		return
	}
	dbSchema := "run_" + strings.ReplaceAll(run.ID, "-", "_")
	dbURL := fmt.Sprintf("postgres://postgres:postgres@127.0.0.1:%d/postgres?sslmode=disable", dbPort)
	apiURL := fmt.Sprintf("http://127.0.0.1:%d", apiPort)
	webURL := fmt.Sprintf("http://127.0.0.1:%d", webPort)
	s.mu.Lock()
	s.runs[run.ID].APIURL, s.runs[run.ID].WebURL = apiURL, webURL
	s.mu.Unlock()

	if err := s.buildDemo(ctx); err != nil {
		s.setRun(run.ID, "error", "build demo: "+err.Error(), nil, dbSchema)
		return
	}

	var children []*childProcess
	cleanup := func() {
		for i := len(children) - 1; i >= 0; i-- {
			children[i].stop()
		}
	}
	defer cleanup()

	backendEnv := []string{
		"PGLITE_DATA_DIR=" + filepath.Join(workDir, "pgdata"),
		"DB_SCHEMA=" + dbSchema,
		fmt.Sprintf("PGPORT=%d", dbPort),
		fmt.Sprintf("PORT=%d", apiPort),
		"BIND_HOST=127.0.0.1",
	}
	backend, err := startChild(s.repo, "node", []string{filepath.Join("examples", "fintech-demo-app", "dist", "server.js")}, backendEnv)
	if err != nil {
		s.setRun(run.ID, "error", "start native backend: "+err.Error(), nil, dbSchema)
		return
	}
	children = append(children, backend)
	if err := waitForHTTP(ctx, backend, apiURL+"/api/health"); err != nil {
		s.setRun(run.ID, "error", "native backend startup: "+err.Error()+"\n"+backend.output.String(), nil, dbSchema)
		return
	}

	appDir := filepath.Join(s.repo, "examples", "fintech-demo-app")
	frontendArgs := []string{filepath.Join(s.repo, "node_modules", "next", "dist", "bin", "next"), "dev", "-H", "127.0.0.1", "-p", fmt.Sprint(webPort)}
	frontendEnv := []string{"NEXT_PUBLIC_DEMO_API_URL=" + apiURL, fmt.Sprintf("PORT=%d", webPort)}
	frontend, err := startChild(appDir, "node", frontendArgs, frontendEnv)
	if err != nil {
		s.setRun(run.ID, "error", "start native frontend: "+err.Error(), nil, dbSchema)
		return
	}
	children = append(children, frontend)
	if err := waitForHTTP(ctx, frontend, webURL); err != nil {
		s.setRun(run.ID, "error", "native frontend startup: "+err.Error()+"\n"+frontend.output.String(), nil, dbSchema)
		return
	}

	s.executeChecks(ctx, run, dbURL, dbSchema, apiURL, webURL)
}

func (s *Server) buildDemo(ctx context.Context) error {
	npm, prefix, err := npmCommand()
	if err != nil {
		return err
	}
	args := append(prefix, "run", "build", "-w", "@verifyplane/fintech-demo")
	command := exec.CommandContext(ctx, npm, args...)
	command.Dir = s.repo
	output, err := command.CombinedOutput()
	if err != nil {
		return fmt.Errorf("%w: %s", err, output)
	}
	return nil
}

func (s *Server) executeChecks(ctx context.Context, run Run, dbURL, dbSchema, apiURL, webURL string) {
	if dbSchema == "" {
		dbSchema = "public"
	}
	s.setRun(run.ID, "running", "", nil, dbSchema)
	before, err := snapshot(ctx, dbURL, dbSchema)
	if err != nil {
		s.setRun(run.ID, "error", "pre-run DB snapshot: "+err.Error(), nil, dbSchema)
		return
	}

	npm, prefix, err := npmCommand()
	if err != nil {
		s.setRun(run.ID, "error", "locate npm: "+err.Error(), nil, dbSchema)
		return
	}
	args := append(prefix, "run", "test:e2e")
	command := exec.CommandContext(ctx, npm, args...)
	command.Dir = s.repo
	command.Env = replaceEnv(os.Environ(), map[string]string{"DEMO_URL": apiURL, "DEMO_WEB_URL": webURL})
	if run.Profile == "payments-bug-injected" {
		command.Env = replaceEnv(command.Env, map[string]string{"INJECT_DUPLICATE_BUG": "1"})
	}
	output, testErr := command.CombinedOutput()
	counts := checkCounts{Passed: countMatches(passedCount, output), Failed: countMatches(failedCount, output), Skipped: countMatches(skippedCount, output)}
	s.mu.Lock()
	s.runs[run.ID].Checks = counts
	s.mu.Unlock()
	after, snapshotErr := snapshot(ctx, dbURL, dbSchema)
	databaseDiff := map[string]any{}
	if snapshotErr == nil {
		databaseDiff = diff(before, after)
	}
	if testErr != nil {
		s.setRun(run.ID, "failed", fmt.Sprintf("e2e: %v\n%s", testErr, output), databaseDiff, dbSchema)
		return
	}
	if snapshotErr != nil {
		s.setRun(run.ID, "error", "post-run DB snapshot: "+snapshotErr.Error(), databaseDiff, dbSchema)
		return
	}
	s.setRun(run.ID, "passed", "", databaseDiff, dbSchema)
}

func countMatches(pattern *regexp.Regexp, data []byte) int {
	match := pattern.FindSubmatch(data)
	if len(match) != 2 {
		return 0
	}
	var count int
	_, _ = fmt.Sscanf(string(match[1]), "%d", &count)
	return count
}

func snapshot(ctx context.Context, databaseURL, schema string) (map[string][]json.RawMessage, error) {
	pool, err := newDBPool(ctx, databaseURL)
	if err != nil {
		return nil, err
	}
	defer pool.Close()
	rows, err := pool.Query(ctx, `SELECT table_schema,table_name FROM information_schema.tables WHERE table_schema=$1 AND table_type='BASE TABLE' ORDER BY 1,2`, schema)
	if err != nil {
		return nil, err
	}
	type tableRef struct{ schema, name string }
	tables := []tableRef{}
	for rows.Next() {
		var table tableRef
		if err := rows.Scan(&table.schema, &table.name); err != nil {
			rows.Close()
			return nil, err
		}
		tables = append(tables, table)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	snapshot := map[string][]json.RawMessage{}
	for _, table := range tables {
		query := fmt.Sprintf(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) FROM %s t`, pgx.Identifier{table.schema, table.name}.Sanitize())
		var data []byte
		if err := pool.QueryRow(ctx, query).Scan(&data); err != nil {
			return nil, err
		}
		var records []json.RawMessage
		if err := json.Unmarshal(data, &records); err != nil {
			return nil, err
		}
		snapshot[table.schema+"."+table.name] = records
	}

	var schemaRows []json.RawMessage
	columns, err := pool.Query(ctx, `SELECT jsonb_build_object('schema',table_schema,'table',table_name,'column',column_name,'type',data_type,'nullable',is_nullable,'default',column_default,'ordinal',ordinal_position,'numeric_precision',numeric_precision,'character_maximum_length',character_maximum_length) FROM information_schema.columns WHERE table_schema=$1 ORDER BY table_name,ordinal_position`, schema)
	if err != nil {
		return nil, err
	}
	for columns.Next() {
		var record []byte
		if err := columns.Scan(&record); err != nil {
			columns.Close()
			return nil, err
		}
		schemaRows = append(schemaRows, record)
	}
	if err := columns.Err(); err != nil {
		columns.Close()
		return nil, err
	}
	columns.Close()
	snapshot["__schema__"] = schemaRows

	constraints, err := pool.Query(ctx, `SELECT jsonb_build_object('schema',table_schema,'table',table_name,'name',constraint_name,'type',constraint_type) FROM information_schema.table_constraints WHERE table_schema=$1 ORDER BY table_name,constraint_name`, schema)
	if err != nil {
		return nil, err
	}
	var constraintRows []json.RawMessage
	for constraints.Next() {
		var record []byte
		if err := constraints.Scan(&record); err != nil {
			constraints.Close()
			return nil, err
		}
		constraintRows = append(constraintRows, record)
	}
	if err := constraints.Err(); err != nil {
		constraints.Close()
		return nil, err
	}
	constraints.Close()
	snapshot["__constraints__"] = constraintRows

	indexes, err := pool.Query(ctx, `SELECT jsonb_build_object('schema',schemaname,'table',tablename,'name',indexname,'definition',indexdef) FROM pg_indexes WHERE schemaname=$1 ORDER BY tablename,indexname`, schema)
	if err != nil {
		return nil, err
	}
	var indexRows []json.RawMessage
	for indexes.Next() {
		var record []byte
		if err := indexes.Scan(&record); err != nil {
			indexes.Close()
			return nil, err
		}
		indexRows = append(indexRows, record)
	}
	if err := indexes.Err(); err != nil {
		indexes.Close()
		return nil, err
	}
	indexes.Close()
	snapshot["__indexes__"] = indexRows
	return snapshot, nil
}

func newDBPool(ctx context.Context, databaseURL string) (*pgxpool.Pool, error) {
	config, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, err
	}
	// PGlite's wire adapter multiplexes over one database connection. Simple
	// protocol avoids prepared-statement name collisions across pgx clients.
	config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	return pgxpool.NewWithConfig(ctx, config)
}

func rowKey(row json.RawMessage) string {
	digest := sha256.Sum256(row)
	return hex.EncodeToString(digest[:])
}

func diff(before, after map[string][]json.RawMessage) map[string]any {
	tables := map[string]any{}
	names := map[string]bool{}
	for name := range before {
		names[name] = true
	}
	for name := range after {
		names[name] = true
	}
	inserted, deleted := 0, 0
	orderedNames := make([]string, 0, len(names))
	for name := range names {
		orderedNames = append(orderedNames, name)
	}
	sort.Strings(orderedNames)
	for _, name := range orderedNames {
		oldCounts, newCounts := map[string]int{}, map[string]int{}
		for _, row := range before[name] {
			oldCounts[rowKey(row)]++
		}
		for _, row := range after[name] {
			newCounts[rowKey(row)]++
		}
		added, removed := []string{}, []string{}
		for hash, count := range newCounts {
			for i := oldCounts[hash]; i < count; i++ {
				added = append(added, hash)
			}
		}
		for hash, count := range oldCounts {
			for i := newCounts[hash]; i < count; i++ {
				removed = append(removed, hash)
			}
		}
		sort.Strings(added)
		sort.Strings(removed)
		inserted += len(added)
		deleted += len(removed)
		if len(added)+len(removed) > 0 {
			tables[name] = map[string]any{"inserted": added, "deleted": removed}
		}
	}
	return map[string]any{"inserted": inserted, "deleted": deleted, "tables": tables}
}

type boundedOutput struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *boundedOutput) Write(data []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	length := len(data)
	if b.buf.Len() < maxCapturedOutput {
		remaining := maxCapturedOutput - b.buf.Len()
		if len(data) > remaining {
			data = data[:remaining]
		}
		_, _ = b.buf.Write(data)
	}
	return length, nil
}

func (b *boundedOutput) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

type childProcess struct {
	cmd    *exec.Cmd
	output *boundedOutput
	done   chan struct{}
	err    error
}

func startChild(directory, executable string, args, extraEnv []string) (*childProcess, error) {
	command := exec.Command(executable, args...)
	command.Dir = directory
	command.Env = replaceEnv(os.Environ(), envMap(extraEnv))
	output := &boundedOutput{}
	command.Stdout, command.Stderr = output, output
	if err := command.Start(); err != nil {
		return nil, err
	}
	child := &childProcess{cmd: command, output: output, done: make(chan struct{})}
	go func() { child.err = command.Wait(); close(child.done) }()
	return child, nil
}

func (p *childProcess) stop() {
	if p == nil || p.cmd.Process == nil {
		return
	}
	_ = p.cmd.Process.Kill()
	select {
	case <-p.done:
	case <-time.After(3 * time.Second):
	}
}

func waitForHTTP(ctx context.Context, child *childProcess, url string) error {
	client := &http.Client{Timeout: time.Second}
	ticker := time.NewTicker(150 * time.Millisecond)
	defer ticker.Stop()
	for {
		request, cancel := context.WithTimeout(ctx, time.Second)
		req, requestErr := http.NewRequestWithContext(request, http.MethodGet, url, nil)
		var response *http.Response
		var err error
		if requestErr == nil {
			response, err = client.Do(req)
		} else {
			err = requestErr
		}
		cancel()
		if err == nil {
			response.Body.Close()
			if response.StatusCode < 500 {
				return nil
			}
		}
		select {
		case <-child.done:
			return fmt.Errorf("process exited (%v): %s", child.err, child.output.String())
		case <-ctx.Done():
			return fmt.Errorf("timeout waiting for %s: %w", url, ctx.Err())
		case <-ticker.C:
		}
	}
}

func availablePort() (int, error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer listener.Close()
	return listener.Addr().(*net.TCPAddr).Port, nil
}

func npmCommand() (string, []string, error) {
	if runtime.GOOS != "windows" {
		return "npm", nil, nil
	}
	npmPath, err := exec.LookPath("npm.cmd")
	if err != nil {
		return "", nil, err
	}
	cli := filepath.Join(filepath.Dir(npmPath), "node_modules", "npm", "bin", "npm-cli.js")
	if _, err := os.Stat(cli); err != nil {
		return "", nil, err
	}
	return "node", []string{cli}, nil
}

func envMap(values []string) map[string]string {
	result := map[string]string{}
	for _, value := range values {
		key, content, ok := strings.Cut(value, "=")
		if ok {
			result[key] = content
		}
	}
	return result
}

func replaceEnv(current []string, updates map[string]string) []string {
	result := make([]string, 0, len(current)+len(updates))
	for _, value := range current {
		key, _, ok := strings.Cut(value, "=")
		if ok {
			if _, replace := updates[key]; replace {
				continue
			}
		}
		result = append(result, value)
	}
	for key, value := range updates {
		result = append(result, key+"="+value)
	}
	return result
}

func main() {
	compose := env("VERIFYPLANE_COMPOSE", "../../docker-compose.yml")
	composePath, err := filepath.Abs(compose)
	if err != nil {
		log.Fatal(err)
	}
	repo := env("VERIFYPLANE_REPO", "../..")
	repoPath, err := filepath.Abs(repo)
	if err != nil {
		log.Fatal(err)
	}
	mode := env("VERIFYPLANE_MODE", "auto")
	if mode != "auto" && mode != "docker" && mode != "native" {
		log.Fatalf("VERIFYPLANE_MODE must be auto, docker, or native; got %q", mode)
	}
	server := &Server{
		runs:    map[string]*Run{},
		mode:    mode,
		compose: composePath,
		repo:    repoPath,
		dbURL:   env("DATABASE_URL", "postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable"),
	}
	encodedKey := os.Getenv("VERIFYPLANE_HMAC_SECRET")
	if encodedKey == "" {
		encodedKey = os.Getenv("RECEIPT_HMAC_KEY")
	}
	if encodedKey != "" {
		server.receiptKey, err = base64.RawURLEncoding.DecodeString(encodedKey)
		if err != nil || len(server.receiptKey) < 32 {
			log.Fatal("VERIFYPLANE_HMAC_SECRET must be base64url for at least 32 bytes")
		}
		server.receiptKeyID = env("RECEIPT_KEY_ID", "verifyplane-hmac-v1")
	} else {
		server.receiptKey = make([]byte, 32)
		if _, err := rand.Read(server.receiptKey); err != nil {
			log.Fatal("create ephemeral receipt key")
		}
		server.receiptKeyID = "ephemeral-process-key"
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		server.respond(w, map[string]string{"status": "ok", "mode": server.mode}, http.StatusOK)
	})
	mux.HandleFunc("/runs", server.start)
	mux.HandleFunc("/runs/", server.get)
	mux.HandleFunc("/auth/signup", server.signup)
	mux.HandleFunc("/auth/login", server.login)
	mux.HandleFunc("/auth/me", server.me)
	mux.HandleFunc("/auth/logout", server.logout)
	mux.HandleFunc("/auth/api-keys", server.createAPIKey)
	address := env("ORCHESTRATOR_ADDR", env("ADDR", "127.0.0.1:8081"))
	log.Printf("orchestrator listening at %s (mode=%s)", address, mode)
	log.Fatal(http.ListenAndServe(address, corsMiddleware(mux, os.Getenv("CORS_ALLOWED_ORIGINS"))))
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
