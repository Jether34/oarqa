import { test } from "node:test";
import assert from "node:assert/strict";
import { formatReceiptMarkdown, signReceipt, verifyReceipt } from "./receipt.js";
import { corsOrigin, isAuthorizedMcpRequest } from "./http-auth.js";

test("optional MCP bearer key accepts only the configured token", () => {
  assert.equal(isAuthorizedMcpRequest(undefined, undefined), true);
  assert.equal(isAuthorizedMcpRequest(undefined, "vp_live_secret"), false);
  assert.equal(isAuthorizedMcpRequest("Bearer wrong", "vp_live_secret"), false);
  assert.equal(isAuthorizedMcpRequest("Bearer vp_live_secret", "vp_live_secret"), true);
});

test("MCP CORS permits the local dashboard and HTTPS Pages sites only", () => {
  assert.equal(corsOrigin("http://localhost:3003"), "http://localhost:3003");
  assert.equal(corsOrigin("https://oarqa.pages.dev"), "https://oarqa.pages.dev");
  assert.equal(corsOrigin("https://evil.pages.dev.example.com"), undefined);
  assert.equal(corsOrigin("http://oarqa.pages.dev"), undefined);
  assert.equal(corsOrigin("https://custom.example.com", "https://custom.example.com"), "https://custom.example.com");
});

test("receipt signature verifies, detects tampering, and formats a PR summary", () => {
  const key = Buffer.alloc(32, 7);
  const receipt = signReceipt({
    schema_version: "verifyplane.receipt/v1",
    receipt_id: "r1",
    run_id: "run1",
    repository: "acme/pay",
    commit_sha: "a".repeat(40),
    profile: "payments",
    status: "passed",
    checks: { passed: 3, failed: 0, skipped: 0 },
    created_at: "2027-01-01T00:00:00.000Z",
    artifact_digest: "b".repeat(64),
  }, key, "test");
  assert.equal(verifyReceipt(receipt, key), true);
  assert.equal(verifyReceipt({ ...receipt, status: "failed" }, key), false);
  const markdown = formatReceiptMarkdown(receipt);
  assert.match(markdown, /VerifyPlane: PASS/);
  assert.match(markdown, /Signed receipt JSON/);
  assert.match(markdown, new RegExp(receipt.signature!.value));
});
