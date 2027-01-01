import express from "express";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const app = express();
app.use((req, res, next) => {
  const origin = req.header("origin");
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")) res.setHeader("Access-Control-Allow-Origin", origin);
    } catch { /* Invalid Origin is not reflected. */ }
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use(express.json());

const openingBalanceCents = 25_000_000;
let pool: Pool;

app.post("/api/webhooks/payment", async (req, res) => {
  const { event_id: eventId, amount, bug } = req.body as { event_id?: string; amount?: number; bug?: boolean };
  if (!eventId || eventId.length > 128 || !Number.isInteger(amount) || (amount ?? 0) <= 0) return res.status(400).json({ error: "invalid event" });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const prior = await client.query("SELECT event_id FROM webhook_events WHERE event_id=$1", [eventId]);
    if (prior.rowCount === 0 || bug) {
      await client.query("INSERT INTO webhook_events(event_id) VALUES($1) ON CONFLICT DO NOTHING", [eventId]);
      await client.query("INSERT INTO ledger_entries(event_id,account,debit,credit) VALUES($1,'customer',$2,0),($1,'cash',0,$2)", [eventId, amount]);
    }
    await client.query("COMMIT");
    res.json({ accepted: true, event_id: eventId });
  } catch (error) {
    await client.query("ROLLBACK");
    res.status(500).json({ error: String(error) });
  } finally {
    client.release();
  }
});

app.get("/api/ledger", async (req, res) => {
  try {
    const eventId = typeof req.query.event_id === "string" ? req.query.event_id : undefined;
    const totals = eventId
      ? await pool.query("SELECT count(*) FILTER (WHERE debit>0)::int AS charge_count, COALESCE(sum(debit),0)::int AS debits, COALESCE(sum(credit),0)::int AS credits FROM ledger_entries WHERE event_id=$1", [eventId])
      : await pool.query("SELECT count(*) FILTER (WHERE debit>0)::int AS charge_count, COALESCE(sum(debit),0)::int AS debits, COALESCE(sum(credit),0)::int AS credits FROM ledger_entries");
    const value = totals.rows[0] as { charge_count: number; debits: number; credits: number };
    const entries = await pool.query(
      `SELECT id, event_id AS "eventId", account, debit, credit, created_at AS "createdAt" FROM ledger_entries ${eventId ? "WHERE event_id=$1" : ""} ORDER BY id DESC LIMIT ${eventId ? 40 : 12}`,
      eventId ? [eventId] : [],
    );
    const eventTotals = eventId
      ? await pool.query("SELECT count(*)::int AS event_count FROM webhook_events WHERE event_id=$1", [eventId])
      : await pool.query("SELECT count(*)::int AS event_count FROM webhook_events");
    res.json({
      chargeCount: value.charge_count,
      balanced: value.debits === value.credits,
      debits: value.debits,
      credits: value.credits,
      eventCount: Number((eventTotals.rows[0] as { event_count: number }).event_count),
      entries: entries.rows,
    });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

app.get("/api/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ status: "ok" }); }
  catch { res.status(503).json({ status: "unavailable" }); }
});

app.get("/api/account", async (_req, res) => {
  try {
    const result = await pool.query("SELECT COALESCE(sum(debit),0)::int AS spent FROM ledger_entries WHERE account='customer'");
    const spentCents = Number((result.rows[0] as { spent: number }).spent);
    res.json({ account_id: "demo-account", display_name: "Demo Customer", balance_cents: openingBalanceCents - spentCents, currency: "USD" });
  } catch (error) {
    res.status(500).json({ error: String(error) });
  }
});

async function main() {
  let db: PGlite | undefined;
  let socket: PGLiteSocketServer | undefined;
  const pgliteDir = process.env.PGLITE_DATA_DIR;
  const dbSchema = process.env.DB_SCHEMA ?? "public";
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(dbSchema)) throw new Error("invalid DB_SCHEMA");
  let databaseUrl = process.env.DATABASE_URL;
  if (pgliteDir) {
    db = await PGlite.create(pgliteDir);
    await db.exec(`CREATE SCHEMA IF NOT EXISTS ${dbSchema}; SET search_path TO ${dbSchema};`);
    const schema = await readFile(fileURLToPath(new URL("../schema.sql", import.meta.url)), "utf8");
    await db.exec(schema);
    const dbPort = Number(process.env.PGPORT ?? 5432);
    socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port: dbPort, maxConnections: 4 });
    await socket.start();
    databaseUrl = `postgres://postgres:postgres@127.0.0.1:${dbPort}/postgres?sslmode=disable`;
  }
  if (!databaseUrl) throw new Error("DATABASE_URL is required unless PGLITE_DATA_DIR is set");
  pool = new Pool({ connectionString: databaseUrl, max: 4, options: pgliteDir ? `-c search_path=${dbSchema}` : undefined });
  const bind = process.env.BIND_HOST ?? (pgliteDir ? "127.0.0.1" : "0.0.0.0");
  const listener = app.listen(Number(process.env.PORT ?? 3001), bind, () => console.error("fintech demo listening"));
  const close = async () => { listener.close(); await pool.end(); if (socket) await socket.stop(); if (db) await db.close(); };
  process.once("SIGTERM", () => void close());
  process.once("SIGINT", () => void close());
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
