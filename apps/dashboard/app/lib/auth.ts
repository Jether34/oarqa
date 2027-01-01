import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { PGlite } from "@electric-sql/pglite";

const scrypt = promisify(scryptCallback);
const sessionCookie = "oarqa_session";
const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1000;
type User = { id: string; email: string; created_at: string };
type Database = { query: <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>; exec: (sql: string) => Promise<unknown> };
const globalDb = globalThis as typeof globalThis & { __oarqaAuthDb?: Promise<Database> };

async function database(): Promise<Database> {
  if (!globalDb.__oarqaAuthDb) {
    globalDb.__oarqaAuthDb = (async () => {
      const folder = process.env.OARQA_AUTH_DATA_DIR ?? path.join(process.cwd(), ".data", "auth-pglite");
      await mkdir(path.dirname(folder), { recursive: true });
      const db = await PGlite.create(folder);
      await db.exec("CREATE TABLE IF NOT EXISTS dashboard_users (id text PRIMARY KEY, email text NOT NULL UNIQUE, salt text NOT NULL, password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE IF NOT EXISTS dashboard_sessions (token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES dashboard_users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL)");
      return db as unknown as Database;
    })();
  }
  return globalDb.__oarqaAuthDb;
}

function tokenHash(token: string) { return createHash("sha256").update(token).digest("hex"); }
function validEmail(value: unknown): value is string { return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
async function passwordHash(password: string, salt: string) { return (await scrypt(password, salt, 64) as Buffer).toString("hex"); }
function safeEqual(left: string, right: string) {
  const a = Buffer.from(left, "hex"); const b = Buffer.from(right, "hex");
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

async function createSession(user: User, requestUrl: string) {
  const db = await database();
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + sessionLifetimeMs);
  await db.query("INSERT INTO dashboard_sessions (token_hash,user_id,expires_at) VALUES ($1,$2,$3)", [tokenHash(token), user.id, expires.toISOString()]);
  const jar = await cookies();
  jar.set(sessionCookie, token, { httpOnly: true, sameSite: "lax", secure: new URL(requestUrl).protocol === "https:", path: "/", expires });
}

export async function signUp(emailInput: unknown, passwordInput: unknown, requestUrl: string) {
  if (!validEmail(emailInput) || typeof passwordInput !== "string" || passwordInput.length < 12 || passwordInput.length > 256) {
    return { ok: false as const, status: 400, error: "Enter a valid email and a password between 12 and 256 characters." };
  }
  const email = emailInput.trim().toLowerCase();
  const salt = randomBytes(16).toString("hex");
  const hash = await passwordHash(passwordInput, salt);
  const user: User = { id: randomBytes(16).toString("hex"), email, created_at: new Date().toISOString() };
  const db = await database();
  try {
    await db.query("INSERT INTO dashboard_users (id,email,salt,password_hash) VALUES ($1,$2,$3,$4)", [user.id, user.email, salt, hash]);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") return { ok: false as const, status: 409, error: "An account with this email already exists. Log in instead." };
    throw error;
  }
  await createSession(user, requestUrl);
  return { ok: true as const, user: { id: user.id, email: user.email } };
}

export async function logIn(emailInput: unknown, passwordInput: unknown, requestUrl: string) {
  if (!validEmail(emailInput) || typeof passwordInput !== "string" || passwordInput.length > 256) return { ok: false as const, status: 400, error: "Enter a valid email and password." };
  const db = await database();
  const rows = await db.query<User & { salt: string; password_hash: string }>("SELECT id,email,created_at,salt,password_hash FROM dashboard_users WHERE email=$1", [emailInput.trim().toLowerCase()]);
  const user = rows.rows[0];
  if (!user || !safeEqual(await passwordHash(passwordInput, user.salt), user.password_hash)) return { ok: false as const, status: 401, error: "Email or password is incorrect." };
  await createSession(user, requestUrl);
  return { ok: true as const, user: { id: user.id, email: user.email } };
}

export async function currentUser(): Promise<{ id: string; email: string } | null> {
  const jar = await cookies();
  const token = jar.get(sessionCookie)?.value;
  if (!token) return null;
  const db = await database();
  const result = await db.query<{ id: string; email: string }>("SELECT u.id,u.email FROM dashboard_sessions s JOIN dashboard_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()", [tokenHash(token)]);
  if (!result.rows[0]) return null;
  return result.rows[0];
}

export async function logOut() {
  const jar = await cookies();
  const token = jar.get(sessionCookie)?.value;
  if (token) await (await database()).query("DELETE FROM dashboard_sessions WHERE token_hash=$1", [tokenHash(token)]);
  jar.delete(sessionCookie);
}
