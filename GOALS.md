# VerifyPlane MVP goals

- [x] **M1 — Project Scaffold & Pinning:** Monorepo with pinned TypeScript MCP v2 server, Go orchestrator, Playwright runner, and Next.js + Express + Postgres fintech demo.
  - Verification: `npm install`; `npm run typecheck`; `npm run build`; `go build ./...`.
- [ ] **M2 — Ephemeral Full-Stack Orchestrator:** Go HTTP service provisions an isolated Compose stack per run, records DB snapshots, computes deterministic row/schema diffs, and tears down.
  - Verification: `go test ./...`; `go build ./...`; `docker compose config`; integration test when Docker daemon is available.
- [ ] **M3 — Deterministic Verification & Fintech Invariants:** Playwright user flow, webhook/idempotency replay, SQL ledger and PII/5xx assertions.
  - Verification: `npm run test:e2e` against demo stack.
- [ ] **M4 — MCP Server:** stdio + HTTP MCP v2 server with four strictly typed tools and compact structured telemetry.
  - Verification: `npm run typecheck`; MCP tool contract tests.
- [ ] **M5 — Signed Receipt & GitHub PR Workflow:** HMAC signed receipt, Markdown summary, required GitHub Action check.
  - Verification: receipt signature round-trip test; YAML parse; workflow invokes verification and fails on non-pass.
- [ ] **M6 — Self-Healing Proof:** Injected duplicate webhook charge fails with stack + DB diff, patched app passes.
  - Verification: integration test asserts both failure and pass receipts.

## Execution log

- Environment: Node `v24.19.0`; PowerShell blocks the `npm` shim, so use `npm.cmd`. Go `go1.27.5` was installed with winget. Docker/Compose is not installed.
- M1 verified: `npm.cmd install` succeeded (0 vulnerabilities); `npm.cmd run typecheck` and `npm.cmd run build` passed for MCP, runner, and demo workspaces; `npm.cmd exec --workspace @verifyplane/fintech-demo -- next build` compiled and prerendered `/`; from `services/orchestrator`, `go mod tidy`, `go test ./...` (`ok ... 0.96s`), and `go build ./...` passed.
- Receipt unit verification: `npm.cmd test -w @verifyplane/mcp-server` passed 1/1 HMAC signature, tamper, and Markdown summary test. GitHub workflow YAML parse passed with `yaml` (`workflow steps 11`).
- M2 code has unit coverage for deterministic row diff: from `services/orchestrator`, `go test ./...` passed. Full Compose provisioning, snapshot integration, `docker compose config`, and teardown are not runtime-verified because Docker is missing. Current implementation seeds a fresh Postgres schema per Compose project; copy-on-write branching is not implemented, so M2 remains open.
- M3 E2E specs cover a browser webhook flow, duplicate delivery/idempotency, ledger balance, health status, and PII omission; the workflow includes an injected-bug expected-failure followed by patched-flow pass. Chromium was installed with Playwright. Latest `npm.cmd run test:e2e` ran all three specs and failed because `127.0.0.1:3000` and `:3001` are not serving (Docker stack unavailable). M3 and M6 remain open pending Compose-backed results and receipt-level proof.
- M4 TypeScript checks/build pass and both stdio and HTTP entry points compile. Tool contract calls against a running orchestrator and actual MCP client verification remain outstanding; M4 remains open.
- M5 HMAC receipt signature/tamper test and workflow YAML parse pass. Receipt issuance is not yet wired into the orchestrator/GitHub check/comment, so M5 remains open.
