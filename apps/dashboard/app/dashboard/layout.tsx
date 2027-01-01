"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { API_BASE } from "../lib/client-api";

export default function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    void fetch(`${API_BASE}/auth/me`, { credentials: "same-origin" })
      .then(async (response) => {
        if (!response.ok) throw new Error("session expired");
        const body = await response.json() as { user?: { email?: string } };
        setEmail(body.user?.email ?? "Workspace member");
      })
      .catch(() => { router.replace("/login?next=/dashboard"); })
      .finally(() => setLoading(false));
  }, [router]);
  async function logout() {
    await fetch(`${API_BASE}/auth/logout`, { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    router.replace("/login");
  }
  if (loading || !email) return <main className="auth-shell"><section className="auth-card"><div className="doc-kicker">VERIFYPLANE CONTROL PLANE</div><h1>Checking workspace session…</h1></section></main>;
  return <><div className="session-bar"><Link href="/dashboard" className="session-brand">OarQA <span>CONTROL PLANE</span></Link><span className="session-user">{email}</span><button className="session-logout" onClick={logout}>Log out</button></div>{children}</>;
}
