import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import net from "node:net";

const checks = [
  ["public landing", "http://127.0.0.1:3003/", "runtime proof"],
  ["system architecture", "http://127.0.0.1:3003/system", "MCP tool reference"],
  ["about", "http://127.0.0.1:3003/about", "2027 autonomous coding era"],
  ["cookbook", "http://127.0.0.1:3003/cookbook", "Add a custom Playwright + DB diff check"],
  ["login route", "http://127.0.0.1:3003/login", "Sign in to the local workspace account"],
  ["signup route", "http://127.0.0.1:3003/signup", "Create a local account"],
  ["fintech sandbox UI", "http://127.0.0.1:3000/", "Recent ledger entries"],
];

for (const [label, url, expected] of checks) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  const html = await response.text();
  assert.equal(response.status, 200, `${label}: ${response.status}`);
  assert.ok(html.toLowerCase().includes(expected.toLowerCase()), `${label}: expected page content missing`);
  console.log(`PASS ${label} (${response.status})`);
}

const dashboard = "http://127.0.0.1:3003";
const denied = await fetch(`${dashboard}/dashboard`, { redirect: "manual" });
assert.equal(denied.status, 307, "dashboard must redirect unauthenticated requests");
console.log("PASS dashboard requires a session (307)");
const email = `smoke-${randomUUID()}@example.test`;
const password = "verifyplane-smoke-password-2027";
const signup = await fetch(`${dashboard}/api/auth/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
assert.equal(signup.status, 201, `signup failed: ${await signup.text()}`);
const signupCookie = signup.headers.get("set-cookie")?.split(";")[0];
assert.ok(signupCookie, "signup must set an HTTP-only session cookie");
console.log("PASS local account signup and session cookie (201)");

const protectedRoutes = [
  ["dashboard preview", "/dashboard", "Verification overview"],
  ["dashboard runs", "/dashboard/runs", "Verification runs"],
  ["dashboard environments", "/dashboard/environments", "Environments"],
  ["dashboard integrations", "/dashboard/integrations", "Integrations"],
  ["dashboard settings", "/dashboard/settings", "Workspace settings"],
];
for (const [label, route, expected] of protectedRoutes) {
  const response = await fetch(`${dashboard}${route}`, { headers: { cookie: signupCookie } });
  const html = await response.text();
  assert.equal(response.status, 200, `${label}: ${response.status}`);
  assert.ok(html.toLowerCase().includes(expected.toLowerCase()), `${label}: expected page content missing`);
  assert.ok(html.includes(email), `${label}: account identity not shown in session header`);
  console.log(`PASS authenticated ${label} (${response.status})`);
}

const logout = await fetch(`${dashboard}/api/auth/logout`, { method: "POST", headers: { cookie: signupCookie }, redirect: "manual" });
assert.equal(logout.status, 303, `logout failed: ${logout.status}`);
const relogin = await fetch(`${dashboard}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
assert.equal(relogin.status, 200, `login failed: ${await relogin.text()}`);
assert.ok(relogin.headers.get("set-cookie"), "login must issue a new session cookie");
console.log("PASS logout and password login round trip");

for (const [label, url] of [
  ["fintech API", "http://127.0.0.1:3001/api/health"],
  ["MCP HTTP", "http://127.0.0.1:3002/health"],
  ["Go orchestrator", "http://127.0.0.1:8081/health"],
]) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200, `${label}: ${response.status}`);
  console.log(`PASS ${label} health (${response.status})`);
}

await new Promise((resolve, reject) => {
  const socket = net.connect(5433, "127.0.0.1");
  socket.once("connect", () => { socket.destroy(); resolve(); });
  socket.once("error", reject);
  socket.setTimeout(3000, () => socket.destroy(new Error("PGlite socket timed out")));
});
console.log("PASS PGlite PostgreSQL wire listener (5433)");
