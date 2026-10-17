/**
 * Fixed 60-second windows for one process. The caller passes the server-derived owner id.
 * A restart clears the counters. Shared limits across instances wait until the job phase.
 */
export const RATE_LIMITS = {
  windowMs: 60_000,
  import: 10,
  scenario_save: 30,
  evidence_prepare: 10,
} as const;

export type RateAction = "import" | "scenario_save" | "evidence_prepare";

export type RateDecision =
  | { allowed: true; remaining: number }
  | { allowed: false; status: 429; retryAfterSeconds: number };

type Bucket = { window: number; count: number };

export function createRateLimiter(limits: typeof RATE_LIMITS = RATE_LIMITS) {
  const buckets = new Map<string, Bucket>();

  return {
    take(ownerId: string, action: RateAction, nowMs: number): RateDecision {
      if (ownerId.trim() === "") throw new TypeError("owner is required");
      if (!Number.isInteger(nowMs) || nowMs < 0) throw new TypeError("now must be a whole millisecond count");
      const limit = limits[action];
      const window = Math.floor(nowMs / limits.windowMs);
      const key = `${action}\u001f${ownerId}`;
      const current = buckets.get(key);
      const count = current !== undefined && current.window === window ? current.count : 0;
      if (count >= limit) {
        const windowEnd = (window + 1) * limits.windowMs;
        return {
          allowed: false,
          status: 429,
          retryAfterSeconds: Math.max(1, Math.ceil((windowEnd - nowMs) / 1000)),
        };
      }
      buckets.set(key, { window, count: count + 1 });
      return { allowed: true, remaining: limit - count - 1 };
    },
  };
}

export function retryAfterHeader(decision: RateDecision): Readonly<Record<string, string>> {
  if (decision.allowed) return {};
  return { "Retry-After": String(decision.retryAfterSeconds) };
}
