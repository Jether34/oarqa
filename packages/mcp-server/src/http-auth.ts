import { timingSafeEqual } from "node:crypto";

export function isAuthorizedMcpRequest(header: string | undefined, expectedKey: string | undefined): boolean {
  if (!expectedKey) return true;
  if (!header?.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(expectedKey);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
