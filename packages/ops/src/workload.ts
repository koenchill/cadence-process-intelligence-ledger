/** Sizing assumption from the plan. This repository has not executed it. */
export const PLANNING_WORKLOAD = {
  eventsPerDataset: 1_000_000,
  concurrentAnalyses: 10,
  simultaneousUsers: 50,
  executed: false,
} as const;

/** Proposed targets. Not observed results. */
export const PROPOSED_SLOS = {
  metadataP95Ms: 500,
  smallImportP95Ms: 5_000,
  monthlyAvailability: "99.9%",
  observed: false,
} as const;

export type LoadMeasurement = {
  queueMs: number;
  computeMs: number;
};

/** Queue delay and compute are timed apart. Chain confirmation is not included. */
export function measureSeparately(steps: { queue: () => void; compute: () => void }): LoadMeasurement {
  const queueStarted = performance.now();
  steps.queue();
  const queueMs = performance.now() - queueStarted;
  const computeStarted = performance.now();
  steps.compute();
  const computeMs = performance.now() - computeStarted;
  return { queueMs, computeMs };
}
