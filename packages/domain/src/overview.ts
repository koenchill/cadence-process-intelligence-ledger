import { elapsedMs } from "./calendar.ts";
import { closedCaseTimings } from "./critical-path.ts";
import { groupCases } from "./baseline.ts";
import type { CalendarPolicy, NormalizedEvent } from "./types.ts";

const HOUR_MS = 3_600_000;

/**
 * Figures printed in the revised plan for the fictional sample, before censoring.
 * The event log is not in this repository, so these values are not engine output.
 */
export const PUBLISHED_SAMPLE_REFERENCE = {
  source: "revised-plan-section-6",
  eventLog: "absent",
  cases: 120,
  events: 738,
  activities: 6,
  variants: 2,
  medianCycleMs: Math.round(43.02 * HOUR_MS),
  p95CycleMs: Math.round(58.78 * HOUR_MS),
  slaMs: 48 * HOUR_MS,
  calendar: "24x7",
  slaAttainment: 0.6667,
  reworkIncidence: 0.15,
  vendorApprovalWaitingShare: 0.6962,
} as const;

export const FINDINGS = ["confirmed_constraint", "policy_wait", "data_artifact", "other"] as const;

export type Finding = (typeof FINDINGS)[number];

export type ConstraintCandidate = {
  activity: string;
  waitingMs: number;
  waitingShare: number;
};

export type VariantCount = {
  activities: string[];
  caseCount: number;
};

export type EdgeCount = {
  from: string;
  to: string;
  count: number;
};

export type ReworkReport = {
  caseCount: number;
  /** Cases with a repeated activity that is not on the expected-repeat list, divided by caseCount. */
  incidence: number | null;
  expectedRepeatCaseCount: number;
};

export type ErrorBand = {
  medianMs: number;
  p95Ms: number;
  slaFraction: number;
};

export type MetricTriple = {
  medianMs: number | null;
  p95Ms: number | null;
  slaFraction: number | null;
};

/** Completed cases divided by calendar length of the declared window. Throughput, not capacity. */
export function completionRate(
  events: readonly NormalizedEvent[],
  windowStart: string,
  windowEnd: string,
  calendar: CalendarPolicy,
): number {
  const lengthMs = windowLengthMs(windowStart, windowEnd, calendar);
  const cases = groupCases(events, Date.parse(windowEnd), calendar);
  return cases.filter((item) => !item.open).length / lengthMs;
}

export function reworkIncidence(events: readonly NormalizedEvent[], expectedRepeats: readonly string[]): ReworkReport {
  const expected = new Set(expectedRepeats);
  const grouped = groupByCase(events);
  let reworkCases = 0;
  let expectedRepeatCaseCount = 0;
  for (const rows of grouped.values()) {
    const counts = activityCounts(rows);
    const repeated = [...counts.entries()].filter(([, count]) => count > 1).map(([activity]) => activity);
    const unexpected = repeated.filter((activity) => !expected.has(activity));
    if (unexpected.length > 0) reworkCases += 1;
    else if (repeated.length > 0) expectedRepeatCaseCount += 1;
  }
  return {
    caseCount: grouped.size,
    incidence: grouped.size === 0 ? null : reworkCases / grouped.size,
    expectedRepeatCaseCount,
  };
}

export function variantsAndEdges(events: readonly NormalizedEvent[]): { variants: VariantCount[]; edges: EdgeCount[] } {
  const variantCounts = new Map<string, { activities: string[]; caseCount: number }>();
  const edgeCounts = new Map<string, EdgeCount>();
  for (const rows of groupByCase(events).values()) {
    const activities = [...rows].sort(byTime).map((row) => row.activity);
    const key = activities.join("\u001f");
    const current = variantCounts.get(key);
    if (current) current.caseCount += 1;
    else variantCounts.set(key, { activities, caseCount: 1 });
    for (let index = 1; index < activities.length; index += 1) {
      const from = activities[index - 1] ?? "";
      const to = activities[index] ?? "";
      const edgeKey = `${from}\u001f${to}`;
      const edge = edgeCounts.get(edgeKey);
      if (edge) edge.count += 1;
      else edgeCounts.set(edgeKey, { from, to, count: 1 });
    }
  }
  return {
    variants: [...variantCounts.values()].sort(byCountThenName),
    edges: [...edgeCounts.values()].sort((left, right) => byCountThenLabel(left.count, right.count, left.from, right.from, left.to, right.to)),
  };
}

/** Activities with idle time before them, highest accumulated wait first. At most five. */
export function constraintCandidates(
  events: readonly NormalizedEvent[],
  calendar: CalendarPolicy,
): ConstraintCandidate[] {
  const waiting = new Map<string, number>();
  for (const timing of closedCaseTimings(events, calendar)) {
    for (const interval of timing.intervals) {
      waiting.set(interval.activity, (waiting.get(interval.activity) ?? 0) + interval.criticalWaitingMs);
    }
  }
  const total = [...waiting.values()].reduce((sum, value) => sum + value, 0);
  if (total === 0) return [];
  return [...waiting.entries()]
    .filter(([, waitingMs]) => waitingMs > 0)
    .sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .slice(0, 5)
    .map(([activity, waitingMs]) => ({ activity, waitingMs, waitingShare: waitingMs / total }));
}

/** Confirmed top-five findings divided by the current top five. Unrecorded candidates count as unconfirmed. */
export function confirmationShare(
  candidates: readonly { activity: string }[],
  findings: readonly { activity: string; finding: Finding }[],
): number | null {
  const top = candidates.slice(0, 5);
  if (top.length === 0) return null;
  const confirmed = new Set(
    findings.filter((item) => item.finding === "confirmed_constraint").map((item) => item.activity),
  );
  return top.filter((candidate) => confirmed.has(candidate.activity)).length / top.length;
}

export function assertErrorBand(band: ErrorBand): void {
  assertWholeMs(band.medianMs, "median");
  assertWholeMs(band.p95Ms, "p95");
  if (!Number.isFinite(band.slaFraction) || band.slaFraction < 0 || band.slaFraction > 1) {
    throw new RangeError("SLA error must be a fraction from 0 to 1");
  }
}

export function predictionError(predicted: MetricTriple, actual: MetricTriple): MetricTriple {
  return {
    medianMs: absoluteDifference(predicted.medianMs, actual.medianMs),
    p95Ms: absoluteDifference(predicted.p95Ms, actual.p95Ms),
    slaFraction: absoluteDifference(predicted.slaFraction, actual.slaFraction),
  };
}

/** False when any compared value is missing. A missing band is not a default. */
export function withinAgreedBand(error: MetricTriple, band: ErrorBand): boolean {
  assertErrorBand(band);
  if (error.medianMs === null || error.p95Ms === null || error.slaFraction === null) return false;
  return error.medianMs <= band.medianMs && error.p95Ms <= band.p95Ms && error.slaFraction <= band.slaFraction;
}

function windowLengthMs(windowStart: string, windowEnd: string, calendar: CalendarPolicy): number {
  const startMs = Date.parse(windowStart);
  const endMs = Date.parse(windowEnd);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) throw new RangeError("window bounds must be instants");
  const lengthMs = Math.round(elapsedMs(startMs, endMs, calendar));
  if (lengthMs <= 0) throw new RangeError("window length must be positive");
  return lengthMs;
}

function groupByCase(events: readonly NormalizedEvent[]): Map<string, NormalizedEvent[]> {
  const grouped = new Map<string, NormalizedEvent[]>();
  for (const event of events) {
    const rows = grouped.get(event.caseId) ?? [];
    rows.push(event);
    grouped.set(event.caseId, rows);
  }
  return grouped;
}

function activityCounts(rows: readonly NormalizedEvent[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.activity, (counts.get(row.activity) ?? 0) + 1);
  return counts;
}

function byTime(left: NormalizedEvent, right: NormalizedEvent): number {
  const start = Date.parse(left.startedAt) - Date.parse(right.startedAt);
  if (start !== 0) return start;
  const end = Date.parse(left.completedAt) - Date.parse(right.completedAt);
  if (end !== 0) return end;
  return left.activity < right.activity ? -1 : left.activity > right.activity ? 1 : 0;
}

function byCountThenName(left: VariantCount, right: VariantCount): number {
  return byCountThenLabel(left.caseCount, right.caseCount, left.activities.join("\u001f"), right.activities.join("\u001f"));
}

function byCountThenLabel(leftCount: number, rightCount: number, left: string, right: string, leftTie = "", rightTie = ""): number {
  if (leftCount !== rightCount) return rightCount - leftCount;
  if (left !== right) return left < right ? -1 : 1;
  if (leftTie === rightTie) return 0;
  return leftTie < rightTie ? -1 : 1;
}

function assertWholeMs(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) throw new RangeError(`${name} error must be a whole millisecond count`);
}

function absoluteDifference(left: number | null, right: number | null): number | null {
  if (left === null || right === null) return null;
  return Math.abs(left - right);
}
