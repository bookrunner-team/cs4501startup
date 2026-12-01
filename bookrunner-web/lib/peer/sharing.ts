// The opt-in toggle for peer tips (default off).
//   on  → share this student's counts now (and they're kept up to date as they save)
//   off → delete their counts right away; the totals drop them at the next nightly refresh
//
// Not on the shared Db interface yet: adding setPeerSharing there needs all three of us.
// Until then the page calls this directly with the signed-in user's Tables.

import type { Tables } from "../db/persisted-db";
import { contributionsFrom } from "./contributions";

export function peerSharing(tables: Tables) {
  if (!tables.peer) throw new Error("These tables don't support peer tips");
  const peer = tables.peer;
  return {
    get: () => peer.getSharing(),
    async set(on: boolean) {
      await peer.setSharing(on);
      if (!on) return peer.replaceContributions([]);
      const { people, links } = await tables.load();
      await peer.replaceContributions(contributionsFrom(people, links));
    },
  };
}
