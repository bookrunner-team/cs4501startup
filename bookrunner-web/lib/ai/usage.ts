// The usage cap: 30 analyze calls an hour per user, 5 for a demo visitor. Over it, the
// route answers 429 with no AI call.
//
// MemoryUsageLimiter counts per server instance. On Vercel each instance has its own
// count, so the real cap moves to a Supabase table with the database work (Feature 11).

export const HOURLY_LIMIT = 30;
export const DEMO_HOURLY_LIMIT = 5;
const HOUR_MS = 60 * 60 * 1000;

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

// One count per user across analyze, drafts and briefs (E57, E77).
export const sharedUsage = new MemoryUsageLimiter();
