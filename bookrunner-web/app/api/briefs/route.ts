// POST /api/briefs { personId } → BriefResult
import { z } from "zod";
import { makePrepBriefFor } from "@/lib/ai/drafts";
import { dbFor, usage } from "@/lib/db/server";
import { draftsLlm } from "../ai-llm";
import { makeAiRoute } from "../ai-route";
import { getSessionUser } from "../session";

const body = z.object({ personId: z.string() });

export const POST = makeAiRoute(
  { getUser: getSessionUser, usage, dbFor: (user) => dbFor(user.id, { demo: user.demo }) },
  body,
  (db, b) => makePrepBriefFor({ llm: draftsLlm(), db })(b.personId),
  "Couldn't open that brief right now.",
);
