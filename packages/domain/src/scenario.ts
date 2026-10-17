import { ADOPTION_HASH, caseAdopted, PRIMARY_SEED, SENSITIVITY_SEED } from "./adoption.ts";
import { assertCalendar } from "./calendar.ts";
import { closedCaseTimings, type ClosedCaseTiming } from "./critical-path.ts";
import { percentile } from "./percentile.ts";
import { ENGINE_VERSION } from "./types.ts";
import type { CalendarPolicy, NormalizedEvent } from "./types.ts";

export type ScenarioParameters = {
  activity: string;
  /** Share of cases selected by the adoption hash. */
  adoption: number;
  /** Fraction of critical waiting removed on adopted cases. */
  waitingReduction: number;
  /** Fraction of critical execution removed on adopted cases. */
  executionReduction: number;
  slaMs: number;
  seed?: string;
};

export type DistributionSummary = {
  medianMs: number | null;
  p95Ms: number | null;
  meanMs: number | null;
  slaAttainment: number | null;
};

export type ModeledCase = {
  caseId: string;
  cycleMs: number;
  modeledCycleMs: number;
  criticalWaitingMs: number;
  criticalExecutionMs: number;
  adopted: boolean;
};

export type ScenarioResult = {
  engineVersion: string;
  hash: typeof ADOPTION_HASH;
  activity: string;
  adoption: number;
  waitingReduction: number;
  executionReduction: number;
  seed: string;
  baseline: DistributionSummary;
  modeled: DistributionSummary;
  medianImprovementMs: number | null;
  p95ImprovementMs: number | null;
  slaAttainmentDelta: number | null;
  /** Mean cycle time if every case is reduced by the adoption fraction. Optimistic mean-only bound. */
  scaledMeanCycleMs: number | null;
  sensitivity: {
    lowMedianImprovementMs: number | null;
    highMedianImprovementMs: number | null;
    inconclusive: boolean;
  };
  downstreamCandidate: string | null;
  cases: ModeledCase[];
};

type Run = {
  cases: ModeledCase[];
  medianImprovementMs: number | null;
};

export function buildScenario(
  events: readonly NormalizedEvent[],
  calendar: CalendarPolicy,
  parameters: ScenarioParameters,
): ScenarioResult {
  assertCalendar(calendar);
  assertParameters(parameters);
  const seed = parameters.seed ?? PRIMARY_SEED;
  const timings = closedCaseTimings(events, calendar);
  const primary = runScenario(timings, parameters, seed);
  const baseline = summarize(primary.cases.map((item) => item.cycleMs), parameters.slaMs);
  const modeled = summarize(primary.cases.map((item) => item.modeledCycleMs), parameters.slaMs);
  const improvements = [
    primary.medianImprovementMs,
    runScenario(timings, parameters, SENSITIVITY_SEED).medianImprovementMs,
    runScenario(timings, scaleReductions(parameters, 0.5), seed).medianImprovementMs,
    runScenario(timings, scaleReductions(parameters, 1.5), seed).medianImprovementMs,
  ].filter((value): value is number => value !== null);

  return {
    engineVersion: ENGINE_VERSION,
    hash: ADOPTION_HASH,
    activity: parameters.activity,
    adoption: parameters.adoption,
    waitingReduction: parameters.waitingReduction,
    executionReduction: parameters.executionReduction,
    seed,
    baseline,
    modeled,
    medianImprovementMs: primary.medianImprovementMs,
    p95ImprovementMs: improvement(baseline.p95Ms, modeled.p95Ms),
    slaAttainmentDelta: delta(modeled.slaAttainment, baseline.slaAttainment),
    scaledMeanCycleMs: scaledMean(timings, parameters),
    sensitivity: {
      lowMedianImprovementMs: improvements.length === 0 ? null : Math.min(...improvements),
      highMedianImprovementMs: improvements.length === 0 ? null : Math.max(...improvements),
      inconclusive: improvements.length === 0 || Math.min(...improvements) <= 0,
    },
    downstreamCandidate: downstreamCandidate(timings, parameters, seed),
    cases: primary.cases,
  };
}

/** Closed-case median, p95, and SLA attainment. The same summary the scenario uses for its modeled distribution. */
export function cycleDistribution(
  events: readonly NormalizedEvent[],
  calendar: CalendarPolicy,
  slaMs: number,
): DistributionSummary {
  assertCalendar(calendar);
  if (slaMs < 0) throw new RangeError("slaMs must be zero or greater");
  return summarize(closedCaseTimings(events, calendar).map((item) => item.cycleMs), slaMs);
}

function runScenario(timings: readonly ClosedCaseTiming[], parameters: ScenarioParameters, seed: string): Run {
  const cases = timings.map((timing) => modelCase(timing, parameters, seed));
  const baselineMedian = percentile(sorted(cases.map((item) => item.cycleMs)), 0.5);
  const modeledMedian = percentile(sorted(cases.map((item) => item.modeledCycleMs)), 0.5);
  return { cases, medianImprovementMs: improvement(baselineMedian, modeledMedian) };
}

function modelCase(timing: ClosedCaseTiming, parameters: ScenarioParameters, seed: string): ModeledCase {
  const matching = timing.intervals.filter((interval) => interval.activity === parameters.activity);
  const criticalWaitingMs = sum(matching.map((interval) => interval.criticalWaitingMs));
  const criticalExecutionMs = sum(matching.map((interval) => interval.criticalExecutionMs));
  const adopted = caseAdopted(timing.caseId, parameters.adoption, seed);
  const removed = adopted
    ? Math.round(parameters.waitingReduction * criticalWaitingMs + parameters.executionReduction * criticalExecutionMs)
    : 0;
  return {
    caseId: timing.caseId,
    cycleMs: timing.cycleMs,
    modeledCycleMs: Math.max(0, timing.cycleMs - removed),
    criticalWaitingMs,
    criticalExecutionMs,
    adopted,
  };
}

function scaledMean(timings: readonly ClosedCaseTiming[], parameters: ScenarioParameters): number | null {
  if (timings.length === 0) return null;
  const total = sum(
    timings.map((timing) => {
      const matching = timing.intervals.filter((interval) => interval.activity === parameters.activity);
      const removable = Math.round(
        parameters.adoption *
          (parameters.waitingReduction * sum(matching.map((interval) => interval.criticalWaitingMs)) +
            parameters.executionReduction * sum(matching.map((interval) => interval.criticalExecutionMs))),
      );
      return Math.max(0, timing.cycleMs - removable);
    }),
  );
  return Math.round(total / timings.length);
}

function downstreamCandidate(
  timings: readonly ClosedCaseTiming[],
  parameters: ScenarioParameters,
  seed: string,
): string | null {
  const totals = new Map<string, number>();
  for (const timing of timings) {
    const adopted = caseAdopted(timing.caseId, parameters.adoption, seed);
    for (const interval of timing.intervals) {
      const remaining =
        adopted && interval.activity === parameters.activity
          ? interval.criticalWaitingMs * (1 - parameters.waitingReduction)
          : interval.criticalWaitingMs;
      totals.set(interval.activity, (totals.get(interval.activity) ?? 0) + remaining);
    }
  }
  let top = parameters.activity;
  let topWait = totals.get(parameters.activity) ?? 0;
  for (const [activity, wait] of totals) {
    if (wait > topWait) {
      top = activity;
      topWait = wait;
    }
  }
  return top === parameters.activity ? null : top;
}

function summarize(values: readonly number[], slaMs: number): DistributionSummary {
  if (values.length === 0) {
    return { medianMs: null, p95Ms: null, meanMs: null, slaAttainment: null };
  }
  const ordered = sorted(values);
  return {
    medianMs: roundOrNull(percentile(ordered, 0.5)),
    p95Ms: roundOrNull(percentile(ordered, 0.95)),
    meanMs: Math.round(sum(values) / values.length),
    slaAttainment: values.filter((value) => value <= slaMs).length / values.length,
  };
}

function scaleReductions(parameters: ScenarioParameters, factor: number): ScenarioParameters {
  return {
    ...parameters,
    waitingReduction: clamp01(parameters.waitingReduction * factor),
    executionReduction: clamp01(parameters.executionReduction * factor),
  };
}

function assertParameters(parameters: ScenarioParameters): void {
  if (parameters.activity.trim() === "") throw new RangeError("scenario activity is required");
  for (const [name, value] of [
    ["adoption", parameters.adoption],
    ["waitingReduction", parameters.waitingReduction],
    ["executionReduction", parameters.executionReduction],
  ] as const) {
    if (value < 0 || value > 1) throw new RangeError(`${name} must be between 0 and 1`);
  }
  if (parameters.slaMs < 0) throw new RangeError("slaMs must be zero or greater");
}

function improvement(baseline: number | null, modeled: number | null): number | null {
  if (baseline === null || modeled === null) return null;
  return baseline - modeled;
}

function delta(modeled: number | null, baseline: number | null): number | null {
  if (modeled === null || baseline === null) return null;
  return modeled - baseline;
}

function sorted(values: readonly number[]): number[] {
  return [...values].sort((left, right) => left - right);
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function roundOrNull(value: number | null): number | null {
  return value === null ? null : Math.round(value);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
