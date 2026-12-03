import { MIN_PEER_CONTRIBUTORS, type PeerTip } from "@/lib/contracts";

// Real tips use anonymous totals from at least five opted-in students.
// Sample tips are labeled and have no contributor count.
export function PeerTips({ tips }: { tips: PeerTip[] }) {
  const shown = tips.filter((t) => t.sample || t.contributors >= MIN_PEER_CONTRIBUTORS);
  if (shown.length === 0) return null;
  return (
    <section className="op-card op-tips" aria-labelledby="op-tips-title">
      <h2 id="op-tips-title" className="op-section-title">
        {shown.every((tip) => tip.sample) ? "Sample Bookrunner Tips" : "Tips from other students"}
      </h2>
      <ul className="op-tips-list">
        {shown.map((t) => (
          <li key={t.id} className="op-tip">
            <p className="op-tip-head">
              <span data-testid="tip-topic" className="op-tip-topic">{t.topic}</span>
              {t.sample ? <span className="op-flag">Sample tip</span> : null}
            </p>
            <p className="op-tip-text">{t.text}</p>
            {!t.sample && <p className="op-small op-muted">From {t.contributors} students</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
