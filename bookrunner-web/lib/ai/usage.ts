// The usage cap: 30 analyze calls an hour per user, 5 for a demo visitor. Over it, the
// route answers 429 with no AI call.
//
// MemoryUsageLimiter counts per server instance; with Supabase set up, the routes use the
// usage_events table instead (lib/db/server.ts), shared by every instance.

export const HOURLY_LIMIT = 30;
export const DEMO_HOURLY_LIMIT = 5;
// Stryker disable all: built once when the file loads. Stryker's Vitest runner can't switch these mutants on (a hand-planted one fails tests but is reported "Survived"), so they'd only add false survivors.
const HOUR_MS = 60 * 60 * 1000;
// Stryker restore all

export interface UsageLimiter {
  // Records one call and returns true, or returns false (recording nothing) when over the limit.
  take(userId: string, limit: number): boolean | Promise<boolean>;
}

export class MemoryUsageLimiter implements UsageLimiter {
  private readonly calls = new Map<string, number[]>();
  constructor(private readonly now: () => number = Date.now) {}

  take(userId: string, limit: number): boolean {
    const since = this.now() - HOUR_MS;
    const recent = (this.calls.get(userId) ?? []).filter((t) => t > since);
    if (recent.length >= limit) {
      this.calls.set(userId, recent);
      return false;
    }
    recent.push(this.now());
    this.calls.set(userId, recent);
    return true;
  }
}
