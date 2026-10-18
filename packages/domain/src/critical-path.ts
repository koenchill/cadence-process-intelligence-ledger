import { elapsedMs } from "./calendar.ts";
import type { CalendarPolicy, NormalizedEvent } from "./types.ts";

export type ActivityInterval = {
  activity: string;
  startMs: number;
  endMs: number;
  criticalWaitingMs: number;
  criticalExecutionMs: number;
};

export type ClosedCaseTiming = {
  caseId: string;
  cycleMs: number;
  intervals: ActivityInterval[];
};

/**
 * Critical execution is the part of an activity that no other activity covers.
 * Critical waiting is the idle gap immediately before an activity, and only when
 * that activity is the sole one starting there. Overlapping time is not removable.
 */
export function closedCaseTimings(events: readonly NormalizedEvent[], calendar: CalendarPolicy): ClosedCaseTiming[] {
  const grouped = new Map<string, NormalizedEvent[]>();
  for (const event of events) {
    const rows = grouped.get(event.caseId) ?? [];
    rows.push(event);
    grouped.set(event.caseId, rows);
  }

  const cases: ClosedCaseTiming[] = [];
  for (const [caseId, rows] of grouped) {
    if (rows.some((row) => row.caseStatus === "open")) continue;
    const intervals = rows.map((row) => ({
      activity: row.activity,
      startMs: Date.parse(row.startedAt),
      endMs: Date.parse(row.completedAt),
    }));
    const startMs = Math.min(...intervals.map((interval) => interval.startMs));
    const endMs = Math.max(...intervals.map((interval) => interval.endMs));
    cases.push({
      caseId,
      cycleMs: Math.round(elapsedMs(startMs, endMs, calendar)),
      intervals: intervals.map((interval) => ({
        ...interval,
        criticalWaitingMs: Math.round(criticalWaitingMs(interval, intervals, calendar)),
        criticalExecutionMs: Math.round(criticalExecutionMs(interval, intervals, calendar)),
      })),
    });
  }
  return cases.sort((left, right) => (left.caseId < right.caseId ? -1 : left.caseId > right.caseId ? 1 : 0));
}

function criticalWaitingMs(
  target: { startMs: number; endMs: number },
  intervals: readonly { startMs: number; endMs: number }[],
  calendar: CalendarPolicy,
): number {
  const others = intervals.filter((interval) => interval !== target);
  if (others.some((interval) => interval.startMs === target.startMs)) return 0;
  if (others.some((interval) => interval.startMs < target.startMs && interval.endMs > target.startMs)) return 0;
  const priorEnds = others.filter((interval) => interval.endMs <= target.startMs).map((interval) => interval.endMs);
  if (priorEnds.length === 0) return 0;
  return elapsedMs(Math.max(...priorEnds), target.startMs, calendar);
}

function criticalExecutionMs(
  target: { startMs: number; endMs: number },
  intervals: readonly { startMs: number; endMs: number }[],
  calendar: CalendarPolicy,
): number {
  const others = intervals.filter((interval) => interval !== target);
  const points = new Set<number>([target.startMs, target.endMs]);
  for (const other of others) {
    const start = Math.max(target.startMs, other.startMs);
    const end = Math.min(target.endMs, other.endMs);
    if (end > start) {
      points.add(start);
      points.add(end);
    }
  }
  const bounds = [...points].sort((left, right) => left - right);
  let overlapped = 0;
  for (let index = 0; index < bounds.length - 1; index += 1) {
    const start = bounds[index];
    const end = bounds[index + 1];
    if (start === undefined || end === undefined || end <= start) continue;
    const covered = others.some((other) => other.startMs < end && other.endMs > start);
    if (covered) overlapped += elapsedMs(start, end, calendar);
  }
  return Math.max(0, elapsedMs(target.startMs, target.endMs, calendar) - overlapped);
}
