import Link from "next/link";
import { notFound } from "next/navigation";

const sections: Record<string, { title: string; detail: string }> = {
  runs: { title: "Verification runs", detail: "Run history is held in the Go process memory and is not persisted across restart. Start the local bug/fix proof from Overview to see a live result." },
  environments: { title: "Environments", detail: "The current native runner creates an isolated PGlite data directory and schema for each run, then removes them during cleanup. Managed environment inventory is not implemented." },
  integrations: { title: "Integrations", detail: "The repository includes MCP over stdio and Streamable HTTP, plus a GitHub Actions pull request workflow. GitHub App installation and webhook management are not implemented." },
  settings: { title: "Workspace settings", detail: "Local account login and sessions are active. Tenant roles, hosted API-key issuance, retention controls, and billing settings require the hosted control plane." },
};

export function generateStaticParams() { return Object.keys(sections).map((section) => ({ section })); }
export default async function DashboardSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const data = sections[section];
  if (!data) notFound();
  return <main className="dashboard-shell"><div className="doc-kicker">WORKSPACE · LOCAL INSTANCE</div><h1 className="dashboard-page-title">{data.title}</h1><div className="preview-banner"><strong>Local control plane.</strong> Hosted organization management and production billing integrations are not connected.</div><section className="doc-card"><h2>{data.title}</h2><p>{data.detail}</p><div className="cta-row"><Link href="/dashboard" className="button button-primary">Back to overview →</Link><Link href="/system" className="button button-outline">Read implementation details</Link></div></section></main>;
}
