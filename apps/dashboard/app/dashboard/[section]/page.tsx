import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiKeyManager } from "../../ui/api-key-manager";
import { RunHistory } from "../../ui/run-history";

const sections: Record<string, { title: string; detail: string }> = {
  runs: { title: "Verification runs", detail: "Run history is held in the Go process memory and is not persisted across restart. Start the local bug/fix proof from Overview to see a live result." },
  environments: { title: "Environments", detail: "The current native runner creates an isolated PGlite data directory and schema for each run, then removes them during cleanup. Managed environment inventory is not implemented." },
  integrations: { title: "Integrations", detail: "The repository includes MCP over stdio and Streamable HTTP, plus a GitHub Actions pull request workflow. GitHub App installation and webhook management are not implemented." },
  settings: { title: "Workspace settings", detail: "Create a scoped MCP bearer key for your account. The raw key is returned once and PostgreSQL retains only its SHA-256 hash." },
};

export function generateStaticParams() { return Object.keys(sections).map((section) => ({ section })); }
export default async function DashboardSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const data = sections[section];
  if (!data) notFound();
  return <main className="dashboard-shell"><div className="doc-kicker">WORKSPACE · ACCOUNT</div><h1 className="dashboard-page-title">{data.title}</h1><section className="doc-card"><h2>{data.title}</h2><p>{data.detail}</p>{section === "runs" && <RunHistory />}{section === "settings" && <ApiKeyManager />}<div className="cta-row"><Link href="/dashboard" className="button button-primary">Back to overview →</Link><Link href="/system" className="button button-outline">Read implementation details</Link></div></section></main>;
}
