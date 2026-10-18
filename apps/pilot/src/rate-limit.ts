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

/** One tenant window holds four owner caps. No gateway is connected. */
export const TENANT_OWNER_FACTOR = 4;

export const TENANT_RATE_LIMITS = {
  windowMs: RATE_LIMITS.windowMs,
  import: RATE_LIMITS.import * TENANT_OWNER_FACTOR,
  scenario_save: RATE_LIMITS.scenario_save * TENANT_OWNER_FACTOR,
  evidence_prepare: RATE_LIMITS.evidence_prepare * TENANT_OWNER_FACTOR,
} as const;

export type RateAction = "import" | "scenario_save" | "evidence_prepare";

export type RateDecision =
  | { allowed: true; remaining: number }
  | { allowed: false; status: 429; retryAfterSeconds: number };

type Bucket = { window: number; count: number };

type WindowLimits = {
  windowMs: number;
  import: number;
  scenario_save: number;
  evidence_prepare: number;
};

export function createRateLimiter(limits: WindowLimits = RATE_LIMITS, tenantLimits: WindowLimits = TENANT_RATE_LIMITS) {
  const buckets = new Map<string, Bucket>();

  return {
    take(ownerId: string, action: RateAction, nowMs: number, tenantId?: string): RateDecision {
      if (ownerId.trim() === "") throw new TypeError("owner is required");
      if (tenantId !== undefined && tenantId.trim() === "") throw new TypeError("tenant is required");
      if (!Number.isInteger(nowMs) || nowMs < 0) throw new TypeError("now must be a whole millisecond count");
      const ownerKey = `${action}\u001f${ownerId}`;
      const tenantKey = tenantId === undefined ? undefined : `${action}\u001ftenant\u001f${tenantId}`;
      const ownerCount = countInWindow(buckets, ownerKey, nowMs, limits.windowMs);
      const tenantCount = tenantKey === undefined ? 0 : countInWindow(buckets, tenantKey, nowMs, tenantLimits.windowMs);
      if (ownerCount >= limits[action] || (tenantKey !== undefined && tenantCount >= tenantLimits[action])) {
        const windowMs = ownerCount >= limits[action] ? limits.windowMs : tenantLimits.windowMs;
        const window = Math.floor(nowMs / windowMs);
        const windowEnd = (window + 1) * windowMs;
        return {
          allowed: false,
          status: 429,
          retryAfterSeconds: Math.max(1, Math.ceil((windowEnd - nowMs) / 1000)),
        };
      }
      buckets.set(ownerKey, { window: Math.floor(nowMs / limits.windowMs), count: ownerCount + 1 });
      if (tenantKey !== undefined) {
        buckets.set(tenantKey, { window: Math.floor(nowMs / tenantLimits.windowMs), count: tenantCount + 1 });
      }
      const ownerRemaining = limits[action] - ownerCount - 1;
      const tenantRemaining = tenantKey === undefined ? ownerRemaining : tenantLimits[action] - tenantCount - 1;
      return { allowed: true, remaining: Math.min(ownerRemaining, tenantRemaining) };
    },
  };
}

function countInWindow(buckets: Map<string, Bucket>, key: string, nowMs: number, windowMs: number): number {
  const window = Math.floor(nowMs / windowMs);
  const current = buckets.get(key);
  return current !== undefined && current.window === window ? current.count : 0;
}

export function retryAfterHeader(decision: RateDecision): Readonly<Record<string, string>> {
  if (decision.allowed) return {};
  return { "Retry-After": String(decision.retryAfterSeconds) };
}
