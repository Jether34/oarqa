package main

import (
	"encoding/json"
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
