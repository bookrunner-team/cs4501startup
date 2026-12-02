// POST /api/notes/analyze, as a function of its dependencies so it can be tested.
//   401 signed out · 400 bad body or over 5,000 characters · 429 over the usage cap
//   (no AI call) · 200 with an AnalyzeResult otherwise.

import { NextResponse } from "next/server";
import { z } from "zod";
import type { AnalyzeInput, AnalyzeNote } from "@/lib/contracts";
import { MAX_NOTE_CHARS } from "@/lib/limits";
import { DEMO_HOURLY_LIMIT, HOURLY_LIMIT, type UsageLimiter } from "@/lib/ai/usage";

import type { SessionUser } from "../../session";
export type { SessionUser };

export interface AnalyzeHandlerDeps {
  getUser: (request: Request) => Promise<SessionUser | null>;
  usage: UsageLimiter;
  analyzeFor: (input: AnalyzeInput) => AnalyzeNote;
}

// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const fieldSource = z.enum(["you", "ai", "import"]);
// Stryker restore all
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const inputSchema = z.object({
  noteText: z.string(),
  writtenOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  people: z.array(z.object({
    id: z.string(),
    name: z.string(),
    nicknames: z.array(z.string()),
    firmId: z.string().nullable(),
    group: z.string().nullable(),
    fieldSources: z.record(z.string(), fieldSource),
    removedAt: z.string().nullable(),
  })),
  openTasks: z.array(z.object({ id: z.string(), personId: z.string(), kind: z.enum(["thank_you", "follow_up", "reach_out", "chat", "add_notes"]), due: z.string().nullable(), label: z.string() })),
  introLinks: z.array(z.object({ fromPersonId: z.string(), toPersonId: z.string() })),
  userFirms: z.array(z.object({ id: z.string(), name: z.string(), kind: z.enum(["bank", "private_equity", "other"]), aliases: z.array(z.string()), groups: z.array(z.string()), ownerId: z.string().nullable() })),
});
// Stryker restore all

export function makeAnalyzeHandler(deps: AnalyzeHandlerDeps) {
  return async function POST(request: Request): Promise<Response> {
    const user = await deps.getUser(request);
    if (!user) return NextResponse.json({ error: "Sign in to analyze notes." }, { status: 401 });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Send the note as JSON." }, { status: 400 });
    }
    const parsed = inputSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "That request isn't a note to analyze." }, { status: 400 });
    const input = parsed.data as AnalyzeInput;
    if (input.noteText.length > MAX_NOTE_CHARS) {
      return NextResponse.json({ error: `Notes can be at most ${MAX_NOTE_CHARS.toLocaleString("en-US")} characters.` }, { status: 400 });
    }

    if (!(await deps.usage.take(user.id, user.demo ? DEMO_HOURLY_LIMIT : HOURLY_LIMIT))) {
      return NextResponse.json({ error: "You've hit the hourly limit. Try again later." }, { status: 429 });
    }

    try {
      return NextResponse.json(await deps.analyzeFor(input)(input));
    } catch (error) {
      // Internal messages can hold raw API responses, so they stay in the server log.
      console.error("Analyze failed:", error);
      return NextResponse.json({ kind: "failed", message: "Couldn't read that note right now. We kept it, so try again in a minute." });
    }
  };
}
