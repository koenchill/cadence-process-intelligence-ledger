/** Calls one tenant may make in a window. This does not choose a destination or call ServiceNow. */
export const CONNECTOR_BUDGET = {
  windowMs: 60_000,
  calls: 60,
} as const;

export type ConnectorBudgetDecision =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number };

type Bucket = { window: number; count: number };

export function createConnectorBudget(budget: { windowMs: number; calls: number } = CONNECTOR_BUDGET) {
  const buckets = new Map<string, Bucket>();

  return {
    take(tenantId: string, nowMs: number): ConnectorBudgetDecision {
      if (tenantId.trim() === "") throw new TypeError("tenant is required");
      if (!Number.isInteger(nowMs) || nowMs < 0) throw new TypeError("now must be a whole millisecond count");
      const window = Math.floor(nowMs / budget.windowMs);
      const current = buckets.get(tenantId);
      const count = current !== undefined && current.window === window ? current.count : 0;
      if (count >= budget.calls) {
        const windowEnd = (window + 1) * budget.windowMs;
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((windowEnd - nowMs) / 1000)) };
      }
      buckets.set(tenantId, { window, count: count + 1 });
      return { allowed: true, remaining: budget.calls - count - 1 };
    },
  };
}
