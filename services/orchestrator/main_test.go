package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestDiffIsDeterministicAndReportsInsertedDeletedRows(t *testing.T) {
	before := map[string][]json.RawMessage{"public.ledger": {json.RawMessage(`{"id":1,"amount":10}`)}}
	after := map[string][]json.RawMessage{"public.ledger": {json.RawMessage(`{"id":1,"amount":11}`), json.RawMessage(`{"id":2,"amount":5}`)}}
	d := diff(before, after)
	if d["inserted"] != 2 || d["deleted"] != 1 {
		t.Fatalf("unexpected diff: %#v", d)
	}
}

func TestAllowedCORSOrigin(t *testing.T) {
	valid := map[string]string{
		"http://localhost:3003":   "http://localhost:3003",
		"https://oarqa.pages.dev": "https://oarqa.pages.dev",
		"https://app.example.com": "https://app.example.com",
	}
	for input, configured := range valid {
		if got := allowedCORSOrigin(input, configured); got == "" {
			t.Errorf("expected %q to be allowed", input)
		}
	}
	for _, input := range []string{"https://evil.pages.dev.example.com", "http://oarqa.pages.dev", "https://user@oarqa.pages.dev", "null"} {
		if got := allowedCORSOrigin(input, ""); got != "" {
			t.Errorf("expected %q to be denied, got %q", input, got)
		}
	}
}

func TestCORSMiddlewarePreflight(t *testing.T) {
	handler := corsMiddleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }), "")
	for _, tc := range []struct {
		origin  string
		status  int
		allowed string
	}{
		{"https://oarqa.pages.dev", http.StatusNoContent, "https://oarqa.pages.dev"},
		{"http://localhost:3003", http.StatusNoContent, "http://localhost:3003"},
		{"https://evil.invalid", http.StatusForbidden, ""},
	} {
		req := httptest.NewRequest(http.MethodOptions, "/runs", nil)
		req.Header.Set("Origin", tc.origin)
		res := httptest.NewRecorder()
		handler.ServeHTTP(res, req)
		if res.Code != tc.status {
			t.Errorf("origin %q status = %d, want %d", tc.origin, res.Code, tc.status)
		}
		if got := res.Header().Get("Access-Control-Allow-Origin"); got != tc.allowed {
			t.Errorf("origin %q allow header = %q, want %q", tc.origin, got, tc.allowed)
		}
	}
}
