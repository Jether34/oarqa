import {test} from "node:test";
import assert from "node:assert/strict";
import {formatReceiptMarkdown,signReceipt,verifyReceipt} from "./receipt.js";
test("receipt signature verifies, detects tampering, and formats a PR summary",()=>{const r=signReceipt({schema_version:"verifyplane.receipt/v1",receipt_id:"r1",run_id:"run1",repository:"acme/pay",commit_sha:"a".repeat(40),profile:"payments",status:"passed",checks:{passed:3,failed:0,skipped:0},created_at:"2027-01-01T00:00:00.000Z",artifact_digest:"b".repeat(64)},Buffer.alloc(32,7),"test");assert.equal(verifyReceipt(r,Buffer.alloc(32,7)),true);assert.equal(verifyReceipt({...r,status:"failed"},Buffer.alloc(32,7)),false);assert.match(formatReceiptMarkdown(r),/VerifyPlane ✅ passed/);});
