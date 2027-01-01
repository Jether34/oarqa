import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "../ui/auth-form";

export const metadata: Metadata = { title: "Get started" };
export default function SignupPage() {
  return <main className="auth-shell"><section className="auth-card"><div className="doc-kicker">WORKSPACE ACCOUNT</div><h1>Start with proof.</h1><p>Create an account in the PostgreSQL-backed VerifyPlane control plane.</p><AuthForm mode="signup" /><div className="auth-links"><Link href="/system">Read the system docs</Link><Link href="/login">Already have an account?</Link></div><div className="auth-footnote">API keys are generated from Workspace Settings and returned once. Billing and email verification are not configured.</div></section></main>;
}
