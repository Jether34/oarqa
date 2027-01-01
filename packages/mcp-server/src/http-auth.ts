import { createHash, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";

const apiKeyPools = new Map<string, Pool>();

export function isAuthorizedMcpRequest(header: string | undefined, expectedKey: string | undefined): boolean {
  if (!expectedKey) return true;
  if (!header?.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(expectedKey);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function corsOrigin(origin: string | undefined, configured = ""): string | undefined {
  if (!origin) return undefined;
  try {
    const parsed = new URL(origin);
    const normalized = parsed.origin;
    const extras = configured.split(",").map((value) => value.trim()).filter(Boolean);
    if (extras.includes(normalized)) return normalized;
    if (parsed.protocol === "http:" && parsed.hostname === "localhost" && parsed.port === "3003") return normalized;
    if (parsed.protocol === "https:" && parsed.hostname.endsWith(".pages.dev")) return normalized;
  } catch { return undefined; }
  return undefined;
}

export async function isAuthorizedMcpRequestAsync(header: string | undefined, staticKey: string | undefined, databaseUrl: string | undefined): Promise<boolean> {
  if (staticKey) return isAuthorizedMcpRequest(header, staticKey);
  if (!databaseUrl) return true;
  if (!header?.startsWith("Bearer ")) return false;
  const token = header.slice(7);
  if (!token.startsWith("vp_live_") || token.length > 200) return false;
  let pool = apiKeyPools.get(databaseUrl);
  if (!pool) { pool = new Pool({ connectionString: databaseUrl, max: 2, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 3000 }); apiKeyPools.set(databaseUrl, pool); }
  const hash = createHash("sha256").update(token).digest("hex");
  const result = await pool.query("SELECT EXISTS(SELECT 1 FROM verifyplane.api_keys WHERE key_hash=$1 AND revoked_at IS NULL) AS valid", [hash]);
  return result.rows[0]?.valid === true;
}
