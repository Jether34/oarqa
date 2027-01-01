"use client";

import { useState } from "react";

type Profile = "payments-bug-injected" | "payments-pr";
type Run = { run_id: string; status: string; error?: string; diff?: { inserted?: number; deleted?: number } };

export function DemoTerminal() {
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function verify(profile: Profile) {
    setBusy(true);
    setRun(null);
    try {
      const response = await fetch("/api/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ profile }) });
      const value = await response.json() as Run;
      if (!response.ok) throw new Error(value.error ?? `HTTP ${response.status}`);
      setRun(value);
    } catch (error) {
      setRun({ run_id: "local-demo", status: "error", error: error instanceof Error ? error.message : "Verification request failed" });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText("claude mcp add --transport http verifyplane http://127.0.0.1:3002/mcp");
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const passed = run?.status === "passed";
  const failed = run?.status === "failed";
  return <div className="terminal-card">
    <div className="terminal-top"><div className="window-dots"><i /><i /><i /></div><span>verifyplane · payment-webhook</span><span className="terminal-live"><b /> LIVE RUN</span></div>
    <div className="terminal-body">
      <div className="terminal-line"><span className="prompt">$</span> agent.verify({`{ flow: "payment-webhook" }`})</div>
      <div className="terminal-line muted"><span className="terminal-check">✓</span> Full-stack replica ready <span className="line-meta">PGlite · isolated schema</span></div>
      <div className="terminal-line muted"><span className="terminal-check">✓</span> Playwright: webhook replay × 2</div>
      <div className={`terminal-line ${failed ? "line-error" : passed ? "line-pass" : "line-warning"}`}><span>{failed ? "×" : passed ? "✓" : "!"}</span> {failed ? "Idempotency invariant failed" : passed ? "All deterministic checks passed" : "Duplicate charge detected in ledger"}</div>
      <div className="diff-box"><div><span className="diff-caption">DATABASE DIFF · ledger_entries</span><span className="diff-badge">{failed || (!run && !busy) ? "+2 rows" : passed ? "+2 rows · balanced" : busy ? "checking…" : "+4 rows"}</span></div><code><em>+ </em> customer  debit  12.50 USD</code><code><em>+ </em> cash      credit 12.50 USD</code>{(failed || (!run && !busy)) && <code className="diff-danger"><em>+ </em> customer  debit  12.50 USD <b>← duplicate</b></code>}</div>
      <div className={`terminal-result ${failed ? "result-fail" : passed ? "result-pass" : ""}`}><span>{busy ? "●" : failed ? "✕" : passed ? "✓" : "↳"}</span> {busy ? "Running isolated verification…" : failed ? "Failed · structured telemetry returned to agent" : passed ? "Passed · signed verification receipt ready" : "Self-healing loop: diagnose → patch → verify"}</div>
      {run?.error && <pre className="run-error">{run.error.slice(0, 900)}</pre>}
      {run?.run_id && <div className="run-id">run {run.run_id} · DB changes {run.diff?.inserted ?? 0} inserted / {run.diff?.deleted ?? 0} deleted</div>}
    </div>
    <div className="terminal-actions"><button className="button button-ghost" onClick={() => verify("payments-bug-injected")} disabled={busy}>{busy ? "Running…" : "Inject duplicate"}</button><button className="button button-green" onClick={() => verify("payments-pr")} disabled={busy}>{busy ? "Running…" : "Run fixed check ↗"}</button></div>
    <div className="terminal-copy"><code>claude mcp add --transport http verifyplane http://127.0.0.1:3002/mcp</code><button onClick={copy} aria-label="Copy Claude MCP command">{copied ? "Copied ✓" : "Copy"}</button></div>
  </div>;
}
