import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { profile?: string } | null;
  if (body?.profile !== "payments-pr" && body?.profile !== "payments-bug-injected") {
    return NextResponse.json({ error: "profile must be payments-pr or payments-bug-injected" }, { status: 400 });
  }

  const base = process.env.VERIFYPLANE_ORCHESTRATOR_URL ?? "http://127.0.0.1:8081";
  const runId = `run_site_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
  const started = await fetch(`${base}/runs?run_id=${encodeURIComponent(runId)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repository: "local/oarqa-demo", commit_sha: "0000000", profile: body.profile }),
    cache: "no-store",
  }).catch(() => null);
  if (!started?.ok) return NextResponse.json({ error: "Could not reach the local verification orchestrator. Start the Go service on port 8081." }, { status: 503 });

  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${base}/runs/${encodeURIComponent(runId)}`, { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return NextResponse.json({ error: "The orchestrator stopped responding during this run.", run_id: runId }, { status: 502 });
    const run = await response.json() as { run_id: string; status: string; error?: string; diff?: unknown; checks?: unknown };
    if (["passed", "failed", "error"].includes(run.status)) return NextResponse.json(run);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return NextResponse.json({ run_id: runId, status: "error", error: "Verification exceeded the four-minute demo limit." }, { status: 504 });
}
