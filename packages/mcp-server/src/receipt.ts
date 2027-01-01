import { createHmac, timingSafeEqual } from "node:crypto";

export type Receipt = {
  schema_version: "verifyplane.receipt/v1";
  receipt_id: string;
  run_id: string;
  repository: string;
  commit_sha: string;
  profile: string;
  status: "passed" | "failed" | "error";
  checks: { passed: number; failed: number; skipped: number };
  created_at: string;
  artifact_digest: string;
  signature?: { algorithm: "HMAC-SHA256"; key_id: string; value: string };
};

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => [key, stable(entry)]),
    );
  }
  return value;
}

function canonical(receipt: Omit<Receipt, "signature">): string {
  return JSON.stringify(stable(receipt));
}

export function signReceipt(
  receipt: Omit<Receipt, "signature">,
  key: Buffer,
  keyId: string,
): Receipt {
  if (key.length < 32) throw new Error("receipt key must be at least 32 bytes");
  const value = createHmac("sha256", key).update(canonical(receipt)).digest("base64url");
  return { ...receipt, signature: { algorithm: "HMAC-SHA256", key_id: keyId, value } };
}

export function verifyReceipt(receipt: Receipt, key: Buffer): boolean {
  if (!receipt.signature || receipt.signature.algorithm !== "HMAC-SHA256") return false;
  const { signature, ...body } = receipt;
  const expected = createHmac("sha256", key).update(canonical(body)).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature.value, "base64url");
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function formatReceiptMarkdown(receipt: Receipt): string {
  const label = receipt.status === "passed" ? "PASS" : receipt.status === "failed" ? "FAIL" : "ERROR";
  return [
    `## VerifyPlane: ${label}`,
    "",
    `**Commit:** \`${receipt.commit_sha.slice(0, 12)}\` | **Profile:** \`${receipt.profile}\` | **Run:** \`${receipt.run_id}\``,
    `**Checks:** ${receipt.checks.passed} passed | ${receipt.checks.failed} failed | ${receipt.checks.skipped} skipped`,
    "",
    `Receipt \`${receipt.receipt_id}\` | Digest \`${receipt.artifact_digest.slice(0, 12)}\` | Signature \`${receipt.signature?.algorithm ?? "unsigned"}\``,
    receipt.signature ? `Key \`${receipt.signature.key_id}\` | HMAC \`${receipt.signature.value}\`` : "Signature unavailable",
    "",
    "<details><summary>Signed receipt JSON</summary>",
    "",
    "```json",
    JSON.stringify(receipt, null, 2),
    "```",
    "",
    "</details>",
  ].join("\n");
}
