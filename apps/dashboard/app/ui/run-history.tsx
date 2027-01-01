"use client";

import { useEffect, useState } from "react";

type Receipt = { receipt_id: string; schema_version: string; commit_sha: string; profile: string; status: string; checks: { passed: number; failed: number; skipped: number }; artifact_digest: string; signature: { algorithm: string; key_id: string; value: string } };
type Run = { run_id: string; status: string; repository?: string; commit_sha?: string; profile?: string; started_at: string; error?: string; receipt?: Receipt };

export function RunHistory() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/runs", { cache: "no-store", credentials: "same-origin" });
        const result = await response.json() as { runs?: Run[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? `HTTP ${response.status}`);
        if (active) { setRuns(result.runs ?? []); setError(""); }
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : "Run history unavailable"); }
    };
    void refresh();
    const timer = window.setInterval(refresh, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  if (error) return <div className="preview-banner">Could not load verification runs: {error}</div>;
  if (!runs.length) return <div className="preview-banner">No runs yet. Start a verification from Overview or connect the MCP server.</div>;
  return <div className="run-history-list">{runs.map((run) => <article className="doc-card run-history-item" key={run.run_id}><div className="run-history-head"><div><span className="doc-kicker">{run.profile ?? "verification"} · {run.repository ?? "repository"}</span><h2>{run.run_id}</h2></div><span className="status-pill">{run.status}</span></div>{run.receipt && <><p>{run.receipt.checks.passed} passed · {run.receipt.checks.failed} failed · {run.receipt.checks.skipped} skipped</p><div className="code-block"><span className="code-label">SIGNED VERIFICATION RECEIPT · {run.receipt.signature.algorithm}</span><pre>{JSON.stringify(run.receipt, null, 2)}</pre></div></>}{run.error && <pre className="run-error">{run.error.slice(0, 1800)}</pre>}</article>)}</div>;
}
