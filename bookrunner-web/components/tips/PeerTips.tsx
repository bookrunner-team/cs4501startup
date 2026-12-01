import { MIN_PEER_CONTRIBUTORS, type PeerTip } from "@/lib/contracts";

// Anonymous totals from other students, opt-in. A tip shows only when at least 5 students fed it,
// and never with names or note text (the Db only hands over topic, text and a count). The demo's
// sample tips are labelled as samples.
export function PeerTips({ tips }: { tips: PeerTip[] }) {
  const shown = tips.filter((t) => t.contributors >= MIN_PEER_CONTRIBUTORS);
  if (shown.length === 0) return null;
  const anySample = shown.some((t) => t.sample);
  return (
    <section className="op-card op-tips" aria-labelledby="op-tips-title">
      <h2 id="op-tips-title" className="op-section-title">Tips from other students</h2>
      <ul className="op-tips-list">
        {shown.map((t) => (
          <li key={t.id} className="op-tip">
            <p className="op-tip-head">
              <span data-testid="tip-topic" className="op-tip-topic">{t.topic}</span>
              {t.sample ? <span className="op-flag">Sample tip</span> : null}
            </p>
            <p className="op-tip-text">{t.text}</p>
            <p className="op-small op-muted">From {t.contributors} students</p>
          </li>
        ))}
      </ul>
      {anySample ? (
        <p className="op-small op-muted op-tips-note">These are made-up examples. Real tips appear once enough students share, never with names or notes.</p>
      ) : null}
    </section>
  );
}
