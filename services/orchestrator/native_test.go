package main

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestNativeOrchestratorCatchesInjectedChargeAndPassesAfterFix(t *testing.T) {
	if env("VERIFYPLANE_TEST_NATIVE", "") != "1" {
		t.Skip("set VERIFYPLANE_TEST_NATIVE=1 to run the full PGlite + Next.js + Playwright integration")
	}
	repo, err := filepath.Abs("../..")
	if err != nil {
		t.Fatal(err)
	}
	server := &Server{runs: map[string]*Run{}, mode: "native", repo: repo}
	for _, item := range []struct {
		id, profile, want string
	}{
		{"native-bug-proof", "payments-bug-injected", "failed"},
		{"native-fixed-proof", "payments-pr", "passed"},
	} {
		run := &Run{ID: item.id, Status: "queued", Started: time.Now().UTC(), Repository: "local/fintech-demo", CommitSHA: strings.Repeat("a", 40), Profile: item.profile}
		server.runs[item.id] = run
		server.execute(item.id)
		if run.Status != item.want {
			t.Fatalf("run %s status = %s, want %s; failure=%s", item.id, run.Status, item.want, run.Error)
		}
		if run.DBSchema == "" || run.Mode != "native" {
			t.Fatalf("run %s did not record its native database branch: %#v", item.id, run)
		}
		if run.Diff == nil || run.Diff["inserted"].(int) < 1 {
			t.Fatalf("run %s did not return row diffs: %#v", item.id, run.Diff)
		}
		if item.want == "failed" && !strings.Contains(run.Error, "webhook replay remains idempotent") {
			t.Fatalf("injected bug returned no actionable Playwright failure: %s", run.Error)
		}
		if _, err := os.Stat(run.runtimeDir); !os.IsNotExist(err) {
			t.Fatalf("run directory was not removed after teardown: %q (%v)", run.runtimeDir, err)
		}
		for _, endpoint := range []string{run.APIURL + "/api/health", run.WebURL} {
			client := http.Client{Timeout: 500 * time.Millisecond}
			if response, err := client.Get(endpoint); err == nil {
				response.Body.Close()
				t.Fatalf("native process still answers after teardown: %s", endpoint)
			}
		}
	}
}
