"use client";

import { useState } from "react";
import { API_BASE } from "../lib/client-api";

export function ApiKeyManager() {
  const [key, setKey] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function createKey() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`${API_BASE}/auth/api-keys`, { method: "POST", credentials: "same-origin" });
      const result = await response.json() as { api_key?: string; error?: string };
      if (!response.ok || !result.api_key) throw new Error(result.error ?? `Request failed (${response.status})`);
      setKey(result.api_key);
      setMessage("Copy this key now. It is shown once; PostgreSQL stores only its SHA-256 hash.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not create API key"); }
    finally { setBusy(false); }
  }
  return <section className="doc-card api-key-card"><h2>Agent API key</h2><p>Create a bearer key for the MCP server. It is tied to this account and can be used by Claude Code or another MCP client.</p>{key && <div className="code-block"><span className="code-label">ONE-TIME SECRET</span><pre>{key}</pre><button className="button button-outline" onClick={() => void navigator.clipboard.writeText(key)}>Copy key</button></div>}<button className="button button-primary" onClick={createKey} disabled={busy}>{busy ? "Creating…" : key ? "Create another key" : "Generate vp_live key"}</button><p className="auth-message" role="status">{message}</p></section>;
}
