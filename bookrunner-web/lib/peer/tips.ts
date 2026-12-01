// Totals (from the nightly job) → the tips shown in "From students like you".
// Only totals with 5 or more students; the wording comes from the counts.

import type { PeerTip } from "../contracts";
import { MIN_PEER_CONTRIBUTORS } from "../contracts";
import { BUILT_IN_FIRMS } from "../firms/catalog";

export interface StatRow {
  firm_id: string;
  group_name: string;
  contributors: number;
  via_intro: number;
  cold: number;
  median_days: number | null;
}

export function tipsFromStats(rows: StatRow[]): PeerTip[] {
  return rows
    .filter((r) => r.contributors >= MIN_PEER_CONTRIBUTORS) // checked again here, not just in the database
    .flatMap((r) => {
      const firm = BUILT_IN_FIRMS.find((f) => f.id === r.firm_id);
      if (!firm) return [];
      const known = r.via_intro + r.cold;
      const how = known === 0 ? null
        : r.via_intro / known >= 0.6 ? "Most students got in through an introduction, not a cold email."
        : r.cold / known >= 0.6 ? "Most students reached this group with a cold email."
        : "About half came through an introduction, half by cold email.";
      const days = r.median_days !== null ? `Typical time from first contact to a chat: ${Math.round(Number(r.median_days))} days.` : null;
      const text = [how, days].filter(Boolean).join(" ");
      if (!text) return [];
      return [{ id: `peer-${r.firm_id}-${r.group_name}`, topic: r.group_name ? `${firm.name} ${r.group_name}` : firm.name, text, contributors: r.contributors, sample: false }];
    });
}
