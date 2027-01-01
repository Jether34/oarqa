import type { Metadata } from "next";
import Link from "next/link";
import { AuthForm } from "../ui/auth-form";

export const metadata: Metadata = { title: "Get started" };
export default function SignupPage() {
  return <main className="auth-shell"><section className="auth-card"><div className="doc-kicker">LOCAL WORKSPACE</div><h1>Start with proof.</h1><p>Create a local account to open the control-plane preview. Credentials stay in this dashboard instance’s PGlite database.</p><AuthForm mode="signup" /><div className="auth-links"><Link href="/system">Read the system docs</Link><Link href="/login">Already have an account?</Link></div><div className="auth-footnote">This local account is not a hosted OarQA subscription. Billing, email verification, and API-key issuance are not connected.</div></section></main>;
}
