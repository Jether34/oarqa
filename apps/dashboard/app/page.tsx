import Link from "next/link";
import { DemoTerminal } from "./ui/demo-terminal";

const loop = [
  { n: "01", icon: "◈", title: "Mirror production state", body: "Spin up the app, services, and an isolated Postgres state for this verification run. Each run gets its own schema and database files." },
  { n: "02", icon: "⌁", title: "Prove the user journey", body: "Run real Playwright browser and API flows. Assert webhook idempotency, ledger balance, health, and response shape." },
  { n: "03", icon: "⌘", title: "Return repair signals", body: "Give the coding agent the failing assertion, captured test output, and deterministic database row diff through MCP." },
  { n: "04", icon: "◉", title: "Attach a verification receipt", body: "Issue an HMAC-SHA256 signed JSON receipt with commit, profile, check counts, artifact digest, and verification status." },
];

export default function Home() {
  return <main>
    <section className="hero page-shell">
      <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-pulse" />THE VERIFICATION LAYER FOR AGENTIC ENGINEERING</div>
        <h1>Ship agent-written code with <span>runtime proof.</span></h1>
        <p className="hero-lede">OarQA runs your real app, database, and critical user flows in isolation—then gives coding agents the evidence to fix what broke before the PR reaches your team.</p>
        <div className="hero-actions"><Link className="button button-primary button-large" href="#demo">Run the live demo <span>↗</span></Link><Link className="button button-outline button-large" href="/system">Explore the system <span>→</span></Link></div>
        <div className="hero-proof"><span><i className="proof-dot" /> Deterministic checks</span><span><i className="proof-dot" /> Per-run DB isolation</span><span><i className="proof-dot" /> Signed receipts</span></div>
      </div>
      <div id="demo" className="hero-demo"><div className="demo-glow" /><DemoTerminal /><div className="demo-caption"><span>REAL RUNS, NOT A TEST SCORE</span><span>Playwright + Postgres diff ↗</span></div></div>
      <div className="hero-grid" aria-hidden="true" />
    </section>

    <section className="signal-strip"><div className="page-shell signal-inner"><span>BUILT FOR THE CODE THAT CARRIES RISK</span><div><b>PAYMENTS</b><i /> <b>LEDGER SYSTEMS</b><i /> <b>FINTECH</b><i /> <b>COMPLIANCE-HEAVY SAAS</b></div><span className="signal-side">TypeScript · Postgres · Playwright</span></div></section>

    <section className="section page-shell" id="how-it-works"><div className="section-heading"><div><div className="eyebrow">THE VERIFYPLANE LOOP</div><h2>From agent commit<br />to evidence.</h2></div><p>Verification follows the code through the seams that unit tests miss: browser, API, database, and retry behavior.</p></div>
      <div className="loop-grid">{loop.map((item) => <article className="loop-card" key={item.n}><div className="card-top"><span className="step-number">{item.n}</span><span className="step-icon">{item.icon}</span></div><h3>{item.title}</h3><p>{item.body}</p><span className="card-wire" /></article>)}</div>
      <div className="flow-line"><span>AGENT CHANGE</span><i /><span>ISOLATED RUN</span><i /><span>DETERMINISTIC PROOF</span><i /><span>PR RECEIPT</span></div>
    </section>

    <section className="comparison-wrap"><div className="page-shell section comparison-section"><div className="section-heading"><div><div className="eyebrow">RUNTIME EVIDENCE OVER CONFIDENCE</div><h2>Passing code is<br />a property of state.</h2></div><p>When code changes retries, money movement, or customer data, a green diff cannot tell you what the system did.</p></div>
      <div className="compare-grid"><div className="compare-card compare-muted"><div className="compare-title"><span className="compare-icon">~</span><span>Generic sandbox / LLM judge</span><span className="compare-tag">INFERENCE</span></div><ul><li>One process, detached from app state</li><li>Mocks can skip the integration seam</li><li>“Looks correct” is not an assertion</li><li>No row-level proof of side effects</li></ul><div className="compare-foot">A plausible answer can still double-charge a customer.</div></div><div className="compare-card compare-bright"><div className="compare-title"><span className="compare-icon">✓</span><span>OarQA deterministic verification</span><span className="compare-tag">OBSERVED</span></div><ul><li>Frontend, API, and database in one run</li><li>Playwright flows and hard invariants</li><li>Before/after schema and row hashes</li><li>Structured failure telemetry for the agent</li></ul><div className="compare-foot">A failed invariant points to what changed and where.</div></div></div>
    </div></section>

    <section className="section page-shell pricing-section" id="pricing"><div className="section-heading"><div><div className="eyebrow">PRICING THAT SCALES WITH THE RISK</div><h2>Start proving.<br />Scale your controls.</h2></div><p>Published starting points for design partners. Hosted billing and self-service account provisioning are not yet connected in this MVP.</p></div>
      <div className="pricing-grid"><article className="price-card"><div className="price-tier">DEVELOPER</div><h3>Free</h3><p className="price-desc">Explore the workflow in a local repo.</p><div className="price-amount">$0 <small>/ forever</small></div><ul><li>Open-source MCP server + CLI</li><li>Local ephemeral verification</li><li>Playwright and database diffs</li><li>Community support</li></ul><Link href="/cookbook" className="button button-outline full-button">Get started locally <span>→</span></Link></article>
        <article className="price-card price-featured"><div className="price-ribbon">TEAM FAVORITE</div><div className="price-tier">TEAM GROWTH</div><h3>$499 <small>/ month</small></h3><p className="price-desc">Shared verification history for teams.</p><div className="price-amount price-small">Hosted control plane <small>planned</small></div><ul><li>Team workspaces and shared receipts</li><li>Hosted verification capacity</li><li>GitHub PR gate and audit history</li><li>Usage and governance controls</li></ul><Link href="/signup" className="button button-primary full-button">Talk to us about Team <span>↗</span></Link></article>
        <article className="price-card"><div className="price-tier">ENTERPRISE / REGULATED</div><h3>From $25k <small>/ year</small></h3><p className="price-desc">Keep data and execution inside your boundary.</p><div className="price-amount price-small">BYOC · security review</div><ul><li>Bring-your-own-cloud deployment</li><li>Policy and egress controls</li><li>Custom retention and audit exports</li><li>Implementation support</li></ul><Link href="/signup" className="button button-outline full-button">Discuss BYOC <span>↗</span></Link></article></div>
      <p className="pricing-note"><span>ⓘ</span> Prices are proposed founding tiers, not purchasable plans yet. <Link href="/about">See what exists today →</Link></p>
    </section>

    <section className="closing-cta"><div className="page-shell closing-inner"><div><div className="eyebrow">YOUR AGENT ALREADY SHIPS FAST</div><h2>Give its changes a<br /><span>way to prove themselves.</span></h2></div><div><p>Start with the local fintech sandbox, or read the architecture and adapt the verification loop to your stack.</p><div className="hero-actions"><Link href="/cookbook" className="button button-primary button-large">Open the cookbook ↗</Link><Link href="/system" className="button button-outline button-large">Read system docs →</Link></div></div></div></section>
  </main>;
}
