# VerifyPlane MVP goals

- [x] **M1 — Project Scaffold & Pinning:** Monorepo contains the TypeScript MCP v2 server, Go orchestrator, Playwright runner, and Next.js + Express + Postgres fintech demo.
  - Verified: `npm.cmd install` (0 vulnerabilities); `npm.cmd run typecheck`; `npm.cmd run build`; demo `next build`; `go build ./...`.
- [x] **M2 — Ephemeral Full-Stack Orchestrator:** Go HTTP service auto-selects Docker Compose or native PGlite, creates an isolated database directory and run-specific schema, snapshots rows and schema, calculates deterministic hashes/diffs, and cleans up processes and temporary files.
  - Verified: from `services/orchestrator`, `go test -count=1 -v ./...` and `go build ./...`; native integration is included below. Docker mode compiles; this host has no Docker executable, so the Docker runtime path was not exercised locally.
- [x] **M3 — Deterministic Verification & Fintech Invariant Engine:** Playwright checks browser payment flow, webhook replay/idempotency, ledger debit-credit balance, health/non-5xx, and public PII omission.
  - Verified: native integration run completed all three passing-profile specs; injected duplicate-charge profile failed idempotency while preserving stack output and database diff.
- [x] **M4 — MCP Server:** SDK v2 stdio and HTTP endpoints expose `run_e2e_verification`, `inspect_db_diff`, `replay_webhook_flow`, and `get_verification_receipt` with strict Zod input/output schemas and structured content.
  - Verified: `npm.cmd run typecheck`; `npm.cmd run build`; MCP SDK client integration test listed and called all four tools over HTTP, then ran verification over stdio.
- [x] **M5 — Signed Receipt & GitHub PR Workflow:** HMAC-SHA256 JSON receipts, tamper detection, Markdown PR summary, and a pull-request workflow that fails when verification fails and appends a signed passing receipt summary.
  - Verified: `npm.cmd test -w @verifyplane/mcp-server` (1/1); end-to-end integration verifies HMAC for failing and passing receipts; workflow parsed with `yaml` and its integration gate was confirmed. Repository branch protection must mark the `verify` job required to prevent merges while it is failing.
- [x] **M6 — Self-Healing Proof:** Deliberate duplicate webhook charge fails with Playwright failure telemetry and DB row diff; patched profile passes through MCP and produces a verifiable signed receipt.
  - Verified: `npm.cmd run test:integration -w @verifyplane/mcp-server` passed: HTTP bug run failed with DB diff, replay passed, stdio fixed run passed with verified HMAC receipt.

## Execution log

- Environment: Node v24.19.0, Go 1.27.5, Windows; Docker/Compose is unavailable. Chromium is installed for Playwright.
- `npm.cmd run typecheck` — passed across MCP server, E2E runner, and demo app.
- `npm.cmd run build` — passed across all workspaces.
- `npm.cmd test -w @verifyplane/mcp-server` — passed 1/1 HMAC signature, tamper, and Markdown formatting test.
- `npm.cmd exec --workspace @verifyplane/fintech-demo -- next build` — passed and prerendered `/`.
- From `services/orchestrator`: `$env:VERIFYPLANE_TEST_NATIVE='1'; & 'C:\Program Files\Go\bin\go.exe' test -count=1 -v ./...` — passed deterministic diff tests, duplicate-charge bug/fix orchestration test, PGlite row/schema snapshot test (28.61s); `go build ./...` passed.
- `$env:GO_BIN='C:\Program Files\Go\bin\go.exe'; npm.cmd run test:integration -w @verifyplane/mcp-server` — passed 1/1; MCP HTTP bug run failed with DB diff, webhook replay passed, and stdio fixed run passed with HMAC receipt verification (40.69s).
- GitHub Actions workflow YAML parsed with the installed `yaml` package; confirmed it invokes the integration gate and appends Markdown to `GITHUB_STEP_SUMMARY`.

## Public product surface milestones (M11–M14)

- [x] **M11 — High-Converting Main Landing Page:** Dark B2B DevTools homepage, live orchestrator-backed bug/fix preview, agent setup copy command, four-step loop, comparison, and proposed transparent pricing.
  - Verified: `npm.cmd run build` prerendered `/`; `npm.cmd run test:smoke` returned 200 for `/` and confirmed dashboard auth; live demo preview was previously exercised for passing and injected-bug profiles against the Go orchestrator.
- [x] **M12 — System Architecture & About:** `/system` architecture/security/MCP reference with request and response examples; `/about` mission and engineering philosophy for the 2027 agentic coding era.
  - Verified: production build generated `/system` and `/about`; `npm.cmd run test:smoke` returned 200 for both.
- [x] **M13 — Developer Cookbook:** Searchable recipes for Claude Code, Cursor/Windsurf, ledger idempotency, GitHub Actions, and extending Playwright plus DB diff assertions. Explicitly records current auth and config-loader limits.
  - Verified: production build generated `/cookbook`; route smoke passed and browser search/tab interaction passed. Optional `MCP_API_KEY` bearer validation uses constant-time comparison; `npm.cmd test -w @verifyplane/mcp-server` passed 2/2 including key acceptance/rejection cases. Dashboard key issuance and arbitrary `verifyplane.config.ts` loading remain clearly documented as unimplemented.
- [x] **M14 — Fintech Demo Polish & Final Verification:** Real balance/ledger UI with valid and injected duplicate webhook actions; full workspace typechecks, production builds, and route/service smoke checks.
  - Verified: `npm.cmd run typecheck` passed; `npm.cmd run build` passed MCP, E2E, fintech backend, and dashboard production builds; `npm.cmd run test:e2e` passed 4/4; `npm.cmd run test:smoke` passed all public routes, authenticated dashboard flows, fintech API, MCP, orchestrator, and PGlite checks; from `services/orchestrator`, `go test -count=1 ./...` and `go build ./...` passed.
  - Push evidence: commit `f3f358b` (`Polish fintech payment and ledger demo`) pushed to `origin/main`.
- M11–M13 push: commit `8e08544` (`Build public VerifyPlane product site and cookbook`) pushed to `origin/main`.
- M14 push: demo polish and verified implementation pushed as commit `f3f358b`.

## Production deployment milestones (M19-M22)

- [x] **M19 - Production hardening, environment wiring, and OCI/Cloudflare configs:** Public API and MCP URLs are build-time environment settings; orchestrator bind, database, HMAC, MCP bind/key, and CORS settings are environment-driven. MCP and Go CORS allow HTTPS `*.pages.dev`, `http://localhost:3003`, and explicitly configured exact origins. Added multi-architecture OCI Dockerfiles, private-network Compose services, Caddy TLS/API/MCP routing, host setup script, and credential-safe ignore rules.
  - Verified: `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd test -w @verifyplane/mcp-server` (3/3), `npm.cmd run test:e2e` (4/4), `npm.cmd run validate:deploy`, and `npm.cmd run test:smoke` passed. From `services/orchestrator`, `go test -count=1 ./...` and `go build ./...` passed. A live temporary MCP listener returned expected CORS/auth statuses 204/403/401/authorized.
- [ ] **M20 - Oracle Cloud Always Free backend deployment:** OCI deployment files are ready, but provisioning has not run. Current host audit found no `C:\Users\garqu\.oci\config`, no `oci` CLI, no SSH private key under `C:\Users\garqu\.ssh` (only known-hosts files), and `ssh-add -l` reported zero loaded agent keys. No OCI instance/region enumeration or remote deploy can be authenticated from this host state.
- [ ] **M21 - Cloudflare frontend deployment:** The dashboard builds as a static export with a Pages Functions same-origin BFF for PostgreSQL-backed signup/login, HttpOnly sessions, API-key issuance, and verification history. Local Pages runtime verification passed on port 3005. Wrangler created the `oarqa` Pages project, assigned `https://oarqa.pages.dev`; the project has no deployments yet. GitHub Actions run [#2](https://github.com/Jether34/oarqa/actions/runs/53157975217) passed SHA-256 checkout, `npm ci`, and dashboard build; its production deploy step was skipped because the Cloudflare/API deployment secrets are not configured. First deployment and exact OCI API binding await M20.
- [ ] **M22 - Live production verification and endpoint publication:** Pending authenticated OCI deployment, supported Cloudflare frontend deployment, production PostgreSQL-backed identity/API-key issuance, and an end-to-end signed receipt check. README intentionally records only local URLs until real production endpoints exist.
- Verification boundary: deployment YAML/configuration validation passed locally, but no OCI VM, public Caddy endpoint, Cloudflare Pages deployment, production account/key, or live receipt exists yet.
- Local control-plane verification: `npm.cmd install`, `npm.cmd audit --audit-level=high` (0 vulnerabilities), `npm.cmd run typecheck`, `npm.cmd run build`, and from `services/orchestrator`, `go test -count=1 ./...` and `go build ./...` passed. Local full-stack Pages/MCP/Go/PostgreSQL smoke passed: static dashboard 200; signup 201 with HttpOnly cookie; API key issued; all 4 MCP tools listed; deterministic `payments-pr` passed; MCP and dashboard receipts carried HMAC-SHA256 signatures; logout invalidated the session. Test account was deleted from PostgreSQL.
- M19 implementation push: commit `4fc529f` (`Harden production configuration and OCI deployment stack`) pushed to `origin/main`.
