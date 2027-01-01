"use client";

import { useCallback, useEffect, useState } from "react";
import "./demo.css";

type Account = { account_id: string; display_name: string; balance_cents: number; currency: string };
type Entry = { id: number; eventId: string; account: string; debit: number; credit: number; createdAt: string };
type Ledger = { chargeCount: number; balanced: boolean; debits: number; credits: number; eventCount: number; entries: Entry[] };
const api = process.env.NEXT_PUBLIC_DEMO_API_URL ?? "http://127.0.0.1:3001";
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

export default function Home() {
  const [account, setAccount] = useState<Account | null>(null);
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [eventId, setEventId] = useState("");
  const [amount, setAmount] = useState("1250");
  const [result, setResult] = useState("Ready for a payment webhook");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const [a, l] = await Promise.all([fetch(`${api}/api/account`), fetch(`${api}/api/ledger`)]);
    if (!a.ok || !l.ok) throw new Error("Demo API is not responding");
    setAccount(await a.json() as Account);
    setLedger(await l.json() as Ledger);
  }, []);

  useEffect(() => { void refresh().catch(() => setResult("Waiting for the demo backend…")); }, [refresh]);

  async function send(duplicate: boolean) {
    if (busy) return;
    setBusy(true);
    const id = eventId || `evt-${crypto.randomUUID()}`;
    const cents = Number(amount);
    setEventId(id);
    setResult(duplicate ? "Replaying the same event with the demo bug enabled…" : "Replaying the same idempotency key twice…");
    try {
      for (let delivery = 0; delivery < 2; delivery++) {
        const response = await fetch(`${api}/api/webhooks/payment`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ event_id: id, amount: cents, ...(duplicate ? { bug: true } : {}) }),
        });
        if (!response.ok) throw new Error(`Webhook delivery ${delivery + 1} returned HTTP ${response.status}`);
      }
      await refresh();
      setResult(duplicate ? "Duplicate webhook replayed · 2 debit postings" : "Payment webhook accepted");
    } catch (error) {
      setResult(error instanceof Error ? error.message : "Payment request failed");
    } finally { setBusy(false); }
  }

  const entries = ledger?.entries ?? [];
  return <main className="bank-app">
    <aside className="bank-sidebar"><a className="bank-brand" href="#top"><span className="bank-mark">V</span><span>VERIFY<span>PLANE</span></span></a><div className="workspace-switch"><span className="workspace-avatar">AC</span><span><b>Acme Payments</b><small>Sandbox workspace</small></span><span className="chevron">⌄</span></div><div className="side-label">WORKSPACE</div><nav className="bank-nav"><a className="active" href="#overview"><span>◫</span> Overview</a><a href="#payments"><span>⇄</span> Payments <small>LIVE</small></a><a href="#ledger"><span>▤</span> Ledger</a><a href="#webhooks"><span>⌁</span> Webhooks</a></nav><div className="side-label side-tools">DEVELOPER TOOLS</div><nav className="bank-nav"><a href="#webhooks"><span>⌘</span> API & webhooks</a><a href="http://127.0.0.1:3002/mcp" target="_blank" rel="noreferrer"><span>◈</span> VerifyPlane MCP <small className="connected">ON</small></a></nav><div className="sidebar-bottom"><span className="online-dot" /> Sandbox environment <span className="env-label">TEST</span><div className="profile-row"><span className="profile-avatar">JD</span><span><b>Jordan Davis</b><small>Owner · demo only</small></span><span className="more">···</span></div></div></aside>
    <section className="bank-main" id="top"><header className="bank-topbar"><div className="breadcrumbs">Workspace <span>/</span> <b>Overview</b></div><div className="top-right"><span className="sandbox-pill"><i /> SANDBOX</span><button className="help-button" aria-label="Help">?</button><span className="top-avatar">JD</span></div></header>
      <div className="bank-content" id="overview"><div className="bank-heading"><div><div className="bank-overline">MONDAY, JANUARY 5, 2027 <span>·</span> PAYMENT OPERATIONS</div><h1>Good morning, Jordan <span>✳</span></h1><p>Here’s what’s happening in your sandbox today.</p></div><div className="heading-actions"><button className="bank-button bank-button-light" onClick={() => void refresh().catch(() => setResult("Could not refresh API data"))}>↻ Refresh</button><button className="bank-button bank-button-dark" onClick={() => { setEventId(`evt-${crypto.randomUUID()}`); document.getElementById("webhooks")?.scrollIntoView({ behavior: "smooth" }); }}>+ New payment</button></div></div>
        <div className="bank-banner"><div className="banner-icon">⌁</div><div><b>See how agents can verify these payment flows.</b><span>Replay a webhook safely, inspect the ledger, and catch duplicate charges before review.</span></div><a href="http://127.0.0.1:3003/#demo" target="_blank" rel="noreferrer">Open VerifyPlane demo ↗</a></div>
        <div className="stats-heading"><h2>Account snapshot</h2><span>Updated just now <i>·</i> USD</span></div><div className="bank-stats"><article className="bank-stat balance-stat"><div className="stat-label">AVAILABLE BALANCE <span>ⓘ</span></div><strong>{account ? money(account.balance_cents) : "—"}</strong><div className="stat-foot"><span className="balance-dot" /> {account?.display_name ?? "Connecting to local API…"}</div><div className="sparkline" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article><article className="bank-stat"><div className="stat-label">LEDGER DEBITS <span>↘</span></div><strong>{money(ledger?.debits ?? 0)}</strong><div className="stat-foot"><span className="tiny-muted">Customer account · all events</span></div><div className="stat-trend">DB snapshot verified locally</div></article><article className="bank-stat"><div className="stat-label">LEDGER CREDITS <span>↗</span></div><strong>{money(ledger?.credits ?? 0)}</strong><div className="stat-foot"><span className="tiny-muted">Cash account · all events</span></div><div className="stat-trend">{ledger?.balanced ? "✓ Debits match credits" : "! Ledger totals differ"}</div></article><article className="bank-stat"><div className="stat-label">WEBHOOK EVENTS <span>⌁</span></div><strong>{ledger?.eventCount ?? 0}</strong><div className="stat-foot"><span className="tiny-muted">Unique idempotency keys</span></div><div className="stat-trend">{ledger?.balanced ? "✓ Ledger balanced" : "! Check invariant"}</div></article></div>
        <section className="payment-workbench" id="webhooks"><div className="workbench-heading"><div><div className="bank-overline">INTERACTIVE SANDBOX</div><h2>Payment webhook replay</h2><p>Send one event twice with the same idempotency key. The second delivery should not post again.</p></div><span className="sandbox-pill"><i /> LIVE API</span></div><div className="webhook-form"><label>AMOUNT (CENTS)<input aria-label="Amount in cents" value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ""))} inputMode="numeric" /></label><label className="event-field">IDEMPOTENCY KEY<input aria-label="Idempotency key" value={eventId} onChange={(event) => setEventId(event.target.value)} placeholder="evt_… (generated on run)" /></label><button className="bank-button bank-button-dark" disabled={busy || !amount} onClick={() => void send(false)}>{busy ? "Sending…" : "Replay payment webhook"} <span>↗</span></button></div><div className="duplicate-panel"><div><span className="warning-icon">!</span><div><b>Fault injection</b><span>Force the second delivery to post again so the ledger invariant catches a duplicate charge.</span></div></div><button className="bank-button bank-button-danger" disabled={busy || !amount} onClick={() => void send(true)}>{busy ? "Sending…" : "Inject duplicate webhook"}</button></div><p className={`webhook-result ${result.includes("Duplicate") ? "result-danger" : result === "Payment webhook accepted" ? "result-good" : ""}`} role="status"><i /> {result}</p></section>
        <section className="ledger-section" id="ledger"><div className="ledger-heading"><div><h2>Recent ledger entries</h2><p>Double-entry postings from the local PostgreSQL-compatible sandbox.</p></div><span className={`balanced-pill ${ledger?.balanced ? "" : "unbalanced"}`}><i /> {ledger?.balanced ? "BALANCED" : "CHECK LEDGER"}</span></div><div className="table-wrap"><table className="ledger-table"><thead><tr><th>EVENT / IDEMPOTENCY KEY</th><th>ACCOUNT</th><th>DEBIT</th><th>CREDIT</th><th>POSTED AT</th><th>STATE</th></tr></thead><tbody>{entries.length ? entries.map((entry) => <tr key={entry.id}><td><code>{entry.eventId}</code></td><td><span className="account-cell"><span className={entry.account === "customer" ? "account-glyph customer-glyph" : "account-glyph cash-glyph"}>{entry.account === "customer" ? "C" : "$"}</span>{entry.account === "customer" ? "Customer" : "Cash"}</span></td><td className={entry.debit ? "debit-value" : "empty-value"}>{entry.debit ? money(entry.debit) : "—"}</td><td className={entry.credit ? "credit-value" : "empty-value"}>{entry.credit ? money(entry.credit) : "—"}</td><td>{new Date(entry.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</td><td><span className="posted-state"><i /> POSTED</span></td></tr>) : <tr><td colSpan={6} className="empty-ledger"><span>▤</span><b>No ledger entries yet</b><small>Replay a payment webhook to create the first double-entry posting.</small></td></tr>}</tbody></table></div><div className="table-foot"><span>Showing latest {entries.length} rows · {ledger?.eventCount ?? 0} payment events</span><button onClick={() => void refresh().catch(() => setResult("Could not refresh API data"))}>Refresh ledger ↻</button></div></section>
        <footer className="bank-footer"><span>© 2027 Acme Payments sandbox</span><span>DEMO DATA · DO NOT USE FOR REAL TRANSACTIONS</span><span>Powered by <a href="http://127.0.0.1:3003" target="_blank" rel="noreferrer">VerifyPlane</a></span></footer>
      </div>
    </section>
  </main>;
}
