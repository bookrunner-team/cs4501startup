// The shared shape of the drafts and briefs routes: sign-in, body check, usage cap,
// then the AI call. analyze has its own handler because its body is an AnalyzeInput.

import { NextResponse } from "next/server";
import type { z } from "zod";
import type { Db } from "@/lib/contracts";
import { DEMO_HOURLY_LIMIT, HOURLY_LIMIT, type UsageLimiter } from "@/lib/ai/usage";
import type { SessionUser } from "./session";

export interface AiRouteDeps {
  getUser: (request: Request) => Promise<SessionUser | null>;
  usage: UsageLimiter;
  dbFor: (user: SessionUser) => Db;
}

export function makeAiRoute<B, R>(deps: AiRouteDeps, body: z.ZodType<B>, run: (db: Db, body: B) => Promise<R>, failedMessage: string) {
  return async function POST(request: Request): Promise<Response> {
    const user = await deps.getUser(request);
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return NextResponse.json({ error: "Send the request as JSON." }, { status: 400 });
    }
    const parsed = body.safeParse(raw);
    if (!parsed.success) return NextResponse.json({ error: "That request is missing something." }, { status: 400 });
    if (!(await deps.usage.take(user.id, user.demo ? DEMO_HOURLY_LIMIT : HOURLY_LIMIT))) {
      return NextResponse.json({ error: "You've hit the hourly limit. Try again later." }, { status: 429 });
    }
    try {
      return NextResponse.json(await run(deps.dbFor(user), parsed.data));
    } catch (error) {
      console.error("AI route failed:", error);
      return NextResponse.json({ kind: "failed", message: failedMessage });
    }
  };
}
