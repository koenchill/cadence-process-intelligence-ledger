import { elapsedMs } from "./calendar.ts";
import { kaplanMeier } from "./kaplan-meier.ts";
import { percentile } from "./percentile.ts";
import { ENGINE_VERSION } from "./types.ts";
import type { BaselineReport, CalendarPolicy, CaseRecord, NormalizedEvent } from "./types.ts";

export function groupCases(
  events: readonly NormalizedEvent[],
  windowEndMs: number,
  calendar: CalendarPolicy,
): CaseRecord[] {
  const grouped = new Map<string, NormalizedEvent[]>();
  for (const event of events) {
    const list = grouped.get(event.caseId) ?? [];
    list.push(event);
    grouped.set(event.caseId, list);
  }
  return [...grouped.entries()].map(([caseId, rows]) => {
    const startMs = Math.min(...rows.map((row) => Date.parse(row.startedAt)));
    const endMs = Math.max(...rows.map((row) => Date.parse(row.completedAt)));
    const open = rows.some((row) => row.caseStatus === "open");
    return {
      caseId,
      startMs,
      endMs,
      open,
      cycleMs: Math.round(elapsedMs(startMs, open ? windowEndMs : endMs, calendar)),
    };
  });
}

/**
 * Start-cohort baseline. p99 is the type-7 percentile of closed-case cycle times
 * in the selected calendar. A case is included only when at least that much
 * calendar time elapsed between its start and the window end.
 */
export function buildBaseline(
  events: readonly NormalizedEvent[],
  windowEnd: string,
  calendar: CalendarPolicy,
): BaselineReport {
  const windowEndMs = Date.parse(windowEnd);
  const openStatusSupplied = events.some((event) => event.caseStatus === "open");
  const cases = groupCases(events, windowEndMs, calendar);
  const p99CycleMs = roundMs(
    percentile(
      cases
        .filter((item) => !item.open)
        .map((item) => item.cycleMs)
        .sort((left, right) => left - right),
      0.99,
    ),
  );
  const cohort = selectCohort(cases, windowEndMs, p99CycleMs, calendar);
  const includedIds = new Set(cohort.map((item) => item.caseId));
  const cohortClosed = cohort
    .filter((item) => !item.open)
    .map((item) => item.cycleMs)
    .sort((left, right) => left - right);

  return {
    engineVersion: ENGINE_VERSION,
    calendar,
    p99CycleMs,
    includedCaseIds: cohort.map((item) => item.caseId).sort(),
    excludedCaseIds: cases
      .filter((item) => !includedIds.has(item.caseId))
      .map((item) => item.caseId)
      .sort(),
    openCaseIds: cases
      .filter((item) => item.open)
      .map((item) => item.caseId)
      .sort(),
    cohort: {
      caseCount: cohort.length,
      closedCount: cohort.filter((item) => !item.open).length,
      openCount: cohort.filter((item) => item.open).length,
      medianCycleMs: roundMs(percentile(cohortClosed, 0.5)),
      p95CycleMs: roundMs(percentile(cohortClosed, 0.95)),
    },
    kaplanMeierMedianCycleMs: openStatusSupplied
      ? kaplanMeier(cohort.map((item) => ({ timeMs: item.cycleMs, event: !item.open }))).medianMs
      : null,
  };
}

function roundMs(value: number | null): number | null {
  return value === null ? null : Math.round(value);
}

function selectCohort(
  cases: readonly CaseRecord[],
  windowEndMs: number,
  p99CycleMs: number | null,
  calendar: CalendarPolicy,
): CaseRecord[] {
  if (p99CycleMs === null) return [];
  return cases.filter((item) => Math.round(elapsedMs(item.startMs, windowEndMs, calendar)) >= p99CycleMs);
}
