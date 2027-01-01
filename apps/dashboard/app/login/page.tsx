import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "../ui/auth-form";

export const metadata: Metadata = { title: "Log in" };
export default function LoginPage() {
  return <main className="auth-shell"><section className="auth-card"><div className="doc-kicker">OARQA CONTROL PLANE</div><h1>Welcome back.</h1><p>Sign in to the local workspace account stored by this dashboard instance.</p><AuthForm mode="login" /><div className="auth-links"><Link href="/cookbook">Run the local demo</Link><Link href="/signup">Create an account</Link></div><div className="auth-footnote">Local single-instance authentication is enabled. Hosted identity, recovery email, and tenant administration are not configured.</div></section></main>;
}
