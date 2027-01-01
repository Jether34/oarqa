# VerifyPlane

VerifyPlane runs deterministic full-stack checks for agent-authored changes. The repository includes a TypeScript MCP server, Go run orchestrator, Playwright fintech fixtures, and a Next.js dashboard.

## Local services

| Service | URL |
| --- | --- |
| Fintech demo | `http://localhost:3000` |
| Fintech API | `http://localhost:3001` |
| MCP HTTP | `http://localhost:3002/mcp` |
| Dashboard | `http://localhost:3003` |
| Orchestrator | `http://localhost:8081` |

Run `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd run test:e2e`, and `npm.cmd run test:smoke` from the repository root. The dashboard build is a static Next.js export with a Cloudflare Pages Function API proxy; `npm.cmd run dev -w @verifyplane/dashboard` serves it through Wrangler on port 3003. Go checks run from `services/orchestrator` with `go test ./...` and `go build ./...`.

## Production configuration

Copy `deploy/oci/.env.example` to `deploy/oci/.env` on a secured deployment host. Set a DNS name in `VERIFYPLANE_DOMAIN`, unique database credentials, a base64url HMAC secret of at least 32 bytes, and the exact frontend origin in `CORS_ALLOWED_ORIGINS`. Then run `deploy/oci/setup-oci.sh`. Caddy terminates TLS on ports 80/443 and routes `/mcp` to MCP and `/api/*` to the orchestrator. PostgreSQL, MCP, and orchestrator ports are private to the Compose network. User API keys are stored as SHA-256 hashes in PostgreSQL and checked by the MCP service.

The dashboard supports `NEXT_PUBLIC_API_URL` for the system page and `NEXT_PUBLIC_MCP_URL` for the Claude setup command. The Pages Function reads its server-side `VERIFYPLANE_API_URL` binding and proxies same-origin account, key, and run-history requests to the orchestrator. The API URL is an endpoint, not a credential.

The local PostgreSQL-backed account store supports signup, login, API-key issuance, and run history. Production endpoints remain unpublished until OCI and Cloudflare are deployed and verified. The `Deploy VerifyPlane Pages frontend` workflow builds on relevant pushes to `main`; it deploys when the repository has `CLOUDFLARE_API_TOKEN` and `VERIFYPLANE_API_URL` secrets plus a `CLOUDFLARE_ACCOUNT_ID` variable. Set `VERIFYPLANE_API_URL` to the OCI API gateway base such as `https://<domain>/api`, and `VERIFYPLANE_MCP_URL` to `https://<domain>/mcp`.
