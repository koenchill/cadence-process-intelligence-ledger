/** Estimate units, not an invoice. One unit is one millionth of a US dollar. */
export const COST_RATES = {
  storagePerEvent: 1,
  computePerCpuSecond: 10,
  connectorPerCall: 5,
  attestation: 100,
} as const;

export type TenantMeters = {
  storedEvents: number;
  cpuSeconds: number;
  connectorCalls: number;
  attestations: number;
};

export function tenantCost(meters: TenantMeters): number {
  assertWhole(meters.storedEvents, "stored events");
  assertWhole(meters.cpuSeconds, "cpu seconds");
  assertWhole(meters.connectorCalls, "connector calls");
  assertWhole(meters.attestations, "attestations");
  return (
    meters.storedEvents * COST_RATES.storagePerEvent +
    meters.cpuSeconds * COST_RATES.computePerCpuSecond +
    meters.connectorCalls * COST_RATES.connectorPerCall +
    meters.attestations * COST_RATES.attestation
  );
}

/** True when the metered estimate is over the budget. Equal to the budget does not alert. */
export function overBudget(cost: number, budget: number): boolean {
  assertWhole(cost, "cost");
  assertWhole(budget, "budget");
  return cost > budget;
}

export function platformCost(tenants: readonly number[]): number {
  return tenants.reduce((sum, cost) => {
    assertWhole(cost, "tenant cost");
    return sum + cost;
  }, 0);
}

function assertWhole(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) throw new TypeError(`${label} must be a whole number`);
}
