import { timingSafeEqual } from "node:crypto";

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
