"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { API_BASE } from "../lib/client-api";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch(`${API_BASE}/auth/${mode}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? `Request failed (${response.status})`);
      router.replace("/dashboard"); router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Authentication failed"); }
    finally { setBusy(false); }
  }
  return <form className="auth-form" onSubmit={submit}>
    <label htmlFor="email">WORK EMAIL</label><input id="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} />
    <label htmlFor="password">PASSWORD</label><input id="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "signup" ? 12 : 1} maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} required />
    {mode === "signup" && <small className="password-hint">Use at least 12 characters. Credentials are hashed before storage.</small>}
    <button className="button button-primary" disabled={busy}>{busy ? "Working…" : mode === "login" ? "Log in to workspace →" : "Create workspace →"}</button>
    <p className="auth-message" role="status">{message}</p>
  </form>;
}
