// POST /api/drafts { personId, kind } → DraftResult
import { z } from "zod";
import { makeDraftMessage } from "@/lib/ai/drafts";
import { sharedUsage } from "@/lib/ai/usage";
import { dbFor } from "@/lib/db/server";
import { draftsLlm } from "../ai-llm";
import { makeAiRoute } from "../ai-route";
import { getSessionUser } from "../session";

const body = z.object({ personId: z.string(), kind: z.enum(["thank_you", "bump", "intro_email"]) });

export const POST = makeAiRoute(
  { getUser: getSessionUser, usage: sharedUsage, dbFor },
  body,
  (db, b) => makeDraftMessage({ llm: draftsLlm(), db })(b.personId, b.kind),
  "Couldn't write that right now.",
);
