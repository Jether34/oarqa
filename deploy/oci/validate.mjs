import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "yaml";

const composeText = await readFile(new URL("./docker-compose.prod.yml", import.meta.url), "utf8");
const compose = parse(composeText);
assert.deepEqual(Object.keys(compose.services).sort(), ["caddy", "mcp", "orchestrator", "postgres"]);
assert.deepEqual(compose.services.postgres.ports ?? [], []);
assert.deepEqual(compose.services.mcp.ports ?? [], []);
assert.deepEqual(compose.services.orchestrator.ports ?? [], []);
assert(compose.services.mcp.expose.includes("3002"));
assert(compose.services.orchestrator.expose.includes("8081"));
assert(compose.services.caddy.ports.some((port) => String(port).startsWith("80:80")));
assert(compose.services.caddy.ports.some((port) => String(port).startsWith("443:443")));
assert.match(compose.services.mcp.environment.VERIFYPLANE_HMAC_SECRET, /VERIFYPLANE_HMAC_SECRET/);
assert.match(compose.services.mcp.environment.MCP_API_KEY, /MCP_API_KEY/);
assert.match(compose.services.orchestrator.environment.DATABASE_URL, /POSTGRES_PASSWORD/);

const [caddy, goDockerfile, gitignore, dockerignore] = await Promise.all([
  readFile(new URL("./Caddyfile", import.meta.url), "utf8"),
  readFile(new URL("./Dockerfile.orchestrator", import.meta.url), "utf8"),
  readFile(new URL("../../.gitignore", import.meta.url), "utf8"),
  readFile(new URL("../../.dockerignore", import.meta.url), "utf8"),
]);
assert.match(caddy, /handle \/mcp\*/);
assert.match(caddy, /handle_path \/api\/\*/);
assert.match(goDockerfile, /TARGETARCH/);
assert.match(goDockerfile, /npx playwright install --with-deps chromium/);
for (const pattern of [".oci/", "*.pem", "*.key", ".env"]) {
  assert(gitignore.includes(pattern), `.gitignore is missing ${pattern}`);
  assert(dockerignore.includes(pattern), `.dockerignore is missing ${pattern}`);
}
console.log("PASS OCI deployment YAML, private service ports, TLS routes, multiarch build, and credential ignore rules");
