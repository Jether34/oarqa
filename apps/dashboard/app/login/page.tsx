import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "../ui/auth-form";

export const metadata: Metadata = { title: "Log in" };
export default function LoginPage() {
  return <main className="auth-shell"><section className="auth-card"><div className="doc-kicker">OARQA CONTROL PLANE</div><h1>Welcome back.</h1><p>Sign in to the workspace account stored by the VerifyPlane API.</p><AuthForm mode="login" /><div className="auth-links"><Link href="/cookbook">Read the developer recipes</Link><Link href="/signup">Create an account</Link></div><div className="auth-footnote">Sessions are short bearer tokens. The API stores only a SHA-256 hash of each session.</div></section></main>;
}
