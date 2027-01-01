import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import "./docs.css";

export const metadata: Metadata = {
  title: { default: "OarQA — Verification that follows the agent", template: "%s · OarQA" },
  description: "Deterministic full-stack verification for autonomous coding agents. Catch broken payment flows, webhook retries, and ledger drift before review.",
};

const nav = [
  ["System", "/system"],
  ["Cookbook", "/cookbook"],
  ["About", "/about"],
  ["Pricing", "/#pricing"],
] as const;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <Link className="brand" href="/" aria-label="OarQA home">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            <span><strong>OarQA</strong><small>VERIFYPLANE</small></span>
          </Link>
          <nav className="top-nav" aria-label="Main navigation">
            {nav.map(([label, href]) => <Link href={href} key={label}>{label}</Link>)}
          </nav>
          <div className="nav-actions"><Link className="login-link" href="/login">Log in</Link><Link className="button button-small button-primary" href="/signup">Get started <span>↗</span></Link></div>
        </header>
        {children}
        <footer className="site-footer"><Link className="brand footer-brand" href="/"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span><span><strong>OarQA</strong><small>VERIFYPLANE</small></span></Link><span>Deterministic proof for code written at agent speed.</span><div><Link href="/system">System</Link><Link href="/cookbook">Cookbook</Link><Link href="/about">About</Link><a href="https://github.com/Jether34/oarqa" target="_blank" rel="noreferrer">GitHub ↗</a></div></footer>
      </body>
    </html>
  );
}
