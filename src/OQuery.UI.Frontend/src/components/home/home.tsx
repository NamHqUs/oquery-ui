import Icon from "../shared/icon/icon";
import "./home-landing.css";

type HomeDestination = "builder" | "metadata" | "sources" | "functions" | "documentation";

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function ActionButton({
  children,
  variant = "primary",
  onClick,
}: {
  children: React.ReactNode;
  variant?: "primary" | "secondary";
  onClick: () => void;
}) {
  return <button className={`hp-button hp-button-${variant}`} type="button" onClick={onClick}>{children}</button>;
}

function Capability({ icon, title, text }: { icon: "schema" | "query" | "database" | "function"; title: string; text: string }) {
  return (
    <article className="hp-capability">
      <span className="hp-capability-icon"><Icon name={icon} size={17} /></span>
      <div><h3>{title}</h3><p>{text}</p></div>
    </article>
  );
}

export default function Home({ onNavigateToPage }: { onNavigateToPage: (page: HomeDestination, fromHome?: boolean, metadataPath?: string) => void }) {
  const openBuilder = () => onNavigateToPage("builder", true);
  const openDocs = () => onNavigateToPage("documentation");

  return (
    <main className="hp">
      <section className="hp-hero" id="hp-top" aria-labelledby="hp-hero-title">
        <div className="hp-hero-copy">
          <div className="hp-status"><i /> The semantic query workspace</div>
          <h1 id="hp-hero-title">Ask better questions.<br /><em>Get closer to the answer.</em></h1>
          <p className="hp-lede">OQuery gives your team a shared language for data. Explore the model, follow real relationships, and turn a business question into a useful result without hand-writing SQL.</p>
          <div className="hp-hero-actions">
            <ActionButton onClick={openBuilder}><Icon name="play" size={13} /> Open the Playground</ActionButton>
            <button className="hp-link-button" type="button" onClick={() => scrollToSection("hp-workflow")}>See the workflow <Icon name="arrow-right" size={13} /></button>
          </div>
          <div className="hp-trust-line"><span>Built for</span><b>Reports</b><i /><b>Admin tools</b><i /><b>Data explorers</b></div>
        </div>
        <div className="hp-hero-visual" aria-label="A static preview of an OQuery workspace">
          <div className="hp-canvas">
            <div className="hp-canvas-top"><span><i /><i /><i /></span><b>team-performance</b><small><Icon name="check" size={11} /> synced</small></div>
            <div className="hp-canvas-body">
              <div className="hp-query-card"><span className="hp-card-label">QUESTION</span><strong>Which sellers lead the largest teams?</strong><code>Seller: FirstName, Members.Count() TeamSize<br />Where TeamSize &gt; 5</code></div>
              <div className="hp-canvas-arrow"><Icon name="arrow-right" size={15} /></div>
              <div className="hp-insight-card"><span className="hp-card-label">INSIGHT</span><div className="hp-bars"><i /><i /><i /><i /><i /></div><strong>Top 5 sellers</strong><small>4 fields · 2 relationships</small></div>
            </div>
            <div className="hp-canvas-footer"><span><Icon name="schema" size={13} /> Sales domain</span><span><Icon name="database" size={13} /> Read-only</span></div>
          </div>
        </div>
      </section>

      <section className="hp-section hp-workflow" id="hp-workflow" aria-labelledby="hp-workflow-title">
        <div className="hp-section-heading"><div><span className="hp-kicker">A BETTER PATH TO DATA</span><h2 id="hp-workflow-title">From business language to working insight.</h2></div><p>Keep the intent visible at every step. Your model carries the complexity so every query stays understandable.</p></div>
        <div className="hp-workflow-grid">
          <article><span className="hp-step-number">01</span><span className="hp-workflow-icon"><Icon name="schema" size={20} /></span><h3>Shape the model</h3><p>Define entities and relationships once, in the vocabulary your team already uses.</p></article>
          <article><span className="hp-step-number">02</span><span className="hp-workflow-icon"><Icon name="query" size={20} /></span><h3>Compose the question</h3><p>Choose fields, traverse relationships, and calculate values without joining tables by hand.</p></article>
          <article><span className="hp-step-number">03</span><span className="hp-workflow-icon"><Icon name="chart-line" size={20} /></span><h3>Share the result</h3><p>Get a clear result your teams can explore, reuse, and trust as the data evolves.</p></article>
        </div>
      </section>

      <section className="hp-section hp-capabilities-section" aria-labelledby="hp-capabilities-title">
        <div className="hp-section-heading"><div><span className="hp-kicker">WHAT STAYS SIMPLE</span><h2 id="hp-capabilities-title">The engine does the heavy lifting.</h2></div><p>OQuery keeps the interface focused while it handles the parts that usually slow teams down.</p></div>
        <div className="hp-capabilities">
          <Capability icon="database" title="One model, many views" text="Adapt the question without rebuilding an endpoint for every variation." />
          <Capability icon="query" title="Readable by design" text="Queries stay close to the words your product and operations teams use." />
          <Capability icon="function" title="Calculations included" text="Aggregate, filter, and compare related data in the same expression." />
          <Capability icon="schema" title="Relationships are explicit" text="Follow the domain model instead of guessing at joins and keys." />
        </div>
      </section>

      <section className="hp-final" aria-labelledby="hp-final-title"><div><span className="hp-kicker">START WITH THE QUESTION</span><h2 id="hp-final-title">Your data is already speaking.<br /><em>Give it a clearer interface.</em></h2></div><div className="hp-final-actions"><ActionButton onClick={openBuilder}><Icon name="play" size={13} /> Open the Playground</ActionButton><ActionButton variant="secondary" onClick={openDocs}><Icon name="file-text" size={13} /> Read the documentation</ActionButton></div></section>
    </main>
  );
}
