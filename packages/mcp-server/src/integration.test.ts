import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { formatReceiptMarkdown, verifyReceipt, type Receipt } from "./receipt.js";

type RunResult = {
  run_id: string;
  status: string;
  error?: string;
  failures?: string[];
  diff?: { inserted?: number; deleted?: number; tables?: Record<string, unknown> };
  changes?: Array<{ table: string; operation: string; row_hash: string }>;
  receipt?: Receipt;
};

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  const port = address.port;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitFor(url: string, process: ChildProcess, output: () => string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (process.exitCode !== null) throw new Error(`process exited ${process.exitCode}: ${output()}`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch { /* Wait for listener startup. */ }
    await delay(100);
  }
  throw new Error(`service did not start at ${url}: ${output()}`);
}

function launch(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): { child: ChildProcess; output: () => string } {
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  let buffer = "";
  const collect = (chunk: Buffer) => { buffer = (buffer + chunk.toString()).slice(-24_000); };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  return { child, output: () => buffer };
}

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  child.kill();
  await Promise.race([
    new Promise<void>((resolve) => child.once("exit", () => resolve())),
    delay(3000),
  ]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<RunResult> {
  const response = await client.callTool({ name, arguments: args });
  assert.equal(response.isError, undefined, `${name}: ${JSON.stringify(response)}`);
  return response.structuredContent as RunResult;
}

async function waitForReceipt(client: Client, runId: string): Promise<RunResult> {
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    const value = await call(client, "get_verification_receipt", { run_id: runId });
    if (["passed", "failed", "error"].includes(value.status)) return value;
    await delay(200);
  }
  throw new Error(`timed out waiting for run ${runId}`);
}

test("MCP HTTP and stdio drive native bug/fix runs and issue verifiable receipts", async (t) => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  const orchestratorDir = path.join(root, "services", "orchestrator");
  const mode = process.env.VERIFYPLANE_TEST_MODE ?? "native";
  const work = await mkdtemp(path.join(tmpdir(), "verifyplane-mcp-test-"));
  const executable = path.join(work, process.platform === "win32" ? "orchestrator.exe" : "orchestrator");
  const go = process.env.GO_BIN ?? "go";
  execFileSync(go, ["build", "-o", executable, "."], { cwd: orchestratorDir, stdio: "pipe" });

  const orchestratorPort = await freePort();
  const httpMcpPort = await freePort();
  const orchestratorURL = `http://127.0.0.1:${orchestratorPort}`;
  const key = Buffer.alloc(32, 19);
  const keyText = key.toString("base64url");
  const commonEnv = {
    ...process.env,
    VERIFYPLANE_MODE: mode,
    VERIFYPLANE_REPO: root,
    VERIFYPLANE_COMPOSE: path.join(root, "docker-compose.yml"),
    ADDR: `127.0.0.1:${orchestratorPort}`,
  };
  const orchestrator = launch(executable, [], orchestratorDir, commonEnv);
  const httpServer = launch(process.execPath, [path.join(root, "packages", "mcp-server", "dist", "index.js")], root, {
    ...process.env,
    MCP_TRANSPORT: "http",
    PORT: String(httpMcpPort),
    ORCHESTRATOR_URL: orchestratorURL,
    RECEIPT_HMAC_KEY: keyText,
    RECEIPT_KEY_ID: "integration-test-key",
  });
  let httpClient: Client | undefined;
  let stdioClient: Client | undefined;
  let stdioTransport: StdioClientTransport | undefined;
  try {
    await waitFor(`${orchestratorURL}/health`, orchestrator.child, orchestrator.output);
    await waitFor(`http://127.0.0.1:${httpMcpPort}/health`, httpServer.child, httpServer.output);

    httpClient = new Client({ name: "verifyplane-integration-http", version: "1.0.0" });
    await httpClient.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${httpMcpPort}/mcp`)));
    const listed = await httpClient.listTools();
    for (const tool of ["run_e2e_verification", "inspect_db_diff", "replay_webhook_flow", "get_verification_receipt"]) {
      assert(listed.tools.some((item) => item.name === tool), `HTTP MCP server omitted ${tool}`);
    }

    const bugStart = await call(httpClient, "run_e2e_verification", {
      repository: "local/fintech-demo",
      commit_sha: "b".repeat(40),
      profile: "payments-bug-injected",
      idempotency_key: `http-bug-${Date.now()}`,
    });
    const bug = await waitForReceipt(httpClient, bugStart.run_id);
    assert.equal(bug.status, "failed");
    assert.match(bug.error ?? "", /webhook replay remains idempotent/);
    assert((bug.diff?.inserted ?? 0) > 0, "failed MCP run omitted row diff");
    const inspected = await call(httpClient, "inspect_db_diff", { run_id: bug.run_id, limit: 25 });
    assert((inspected.changes?.length ?? 0) > 0, "inspect_db_diff returned no row hashes");
    assert(bug.receipt && verifyReceipt(bug.receipt, key), "failed run receipt signature did not verify");

    const replay = await call(httpClient, "replay_webhook_flow", {
      run_id: bug.run_id,
      flow: "payment-webhook",
      fixture_set: "payments-v1",
    });
    assert.equal(replay.status, "passed", replay.failures?.join("\n"));

    stdioTransport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(root, "packages", "mcp-server", "dist", "index.js")],
      cwd: root,
      env: {
        ...process.env,
        ORCHESTRATOR_URL: orchestratorURL,
        RECEIPT_HMAC_KEY: keyText,
        RECEIPT_KEY_ID: "integration-test-key",
      } as Record<string, string>,
      stderr: "pipe",
    });
    stdioClient = new Client({ name: "verifyplane-integration-stdio", version: "1.0.0" });
    await stdioClient.connect(stdioTransport);
    const fixedStart = await call(stdioClient, "run_e2e_verification", {
      repository: "local/fintech-demo",
      commit_sha: "c".repeat(40),
      profile: "payments-pr",
      idempotency_key: `stdio-fixed-${Date.now()}`,
    });
    const fixed = await waitForReceipt(stdioClient, fixedStart.run_id);
    assert.equal(fixed.status, "passed", fixed.error);
    assert(fixed.receipt && verifyReceipt(fixed.receipt, key), "passing run receipt signature did not verify");
    assert.equal(fixed.receipt?.checks.failed, 0);
    const summary = fixed.receipt ? formatReceiptMarkdown(fixed.receipt) : "";
    if (process.env.GITHUB_STEP_SUMMARY && fixed.receipt) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n\n`);
    t.diagnostic(`${mode} HTTP bug run ${bug.run_id} failed with diff; webhook replay passed; stdio fixed run ${fixed.run_id} passed with verifiable HMAC receipt.`);
  } finally {
    if (stdioClient) await stdioClient.close().catch(() => undefined);
    if (stdioTransport) await stdioTransport.close().catch(() => undefined);
    if (httpClient) await httpClient.close().catch(() => undefined);
    await stop(httpServer.child);
    await stop(orchestrator.child);
    await rm(work, { recursive: true, force: true });
  }
});
