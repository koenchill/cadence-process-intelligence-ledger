import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBaseline } from "../src/baseline.ts";
import { validateImport } from "../src/validate.ts";
import type { RawEvent } from "../src/types.ts";

const HOUR = 3_600_000;

function event(caseId: string, start: string, end: string, caseStatus?: "open" | "closed"): RawEvent {
  return {
    caseId,
    activity: "Work",
    startedAt: start,
    completedAt: end,
    ...(caseStatus ? { caseStatus } : {}),
  };
}

test("late starts are excluded and the cohort median uses closed cases only", () => {
  const imported = validateImport(
    [
      event("A", "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z"),
      event("B", "2026-01-01T00:00:00Z", "2026-01-03T00:00:00Z"),
      event("C", "2026-01-01T00:00:00Z", "2026-01-06T00:00:00Z"),
      event("D", "2026-01-30T00:00:00Z", "2026-01-31T00:00:00Z"),
      event("E", "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", "open"),
    ],
    { windowStart: "2026-01-01T00:00:00Z", windowEnd: "2026-01-31T00:00:00Z" },
  );

  const baseline = buildBaseline(imported.events, imported.windowEnd, { kind: "24x7" });
  const expectedP99 = Math.round((48 + 0.97 * (120 - 48)) * HOUR);
  assert.equal(baseline.p99CycleMs, expectedP99);
  assert.deepEqual(baseline.includedCaseIds, ["A", "B", "C", "E"]);
  assert.deepEqual(baseline.excludedCaseIds, ["D"]);
  assert.deepEqual(baseline.openCaseIds, ["E"]);
  assert.equal(baseline.cohort.medianCycleMs, 48 * HOUR);
  assert.equal(baseline.cohort.p95CycleMs, Math.round((48 + 0.9 * (120 - 48)) * HOUR));
  assert.equal(baseline.kaplanMeierMedianCycleMs, 48 * HOUR);
  assert.equal(baseline.cohort.openCount, 1);
});

test("without an open status the survival estimate stays unset", () => {
  const imported = validateImport(
    [event("A", "2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z")],
    { windowStart: "2026-01-01T00:00:00Z", windowEnd: "2026-01-31T00:00:00Z" },
  );
  const baseline = buildBaseline(imported.events, imported.windowEnd, { kind: "24x7" });
  assert.equal(baseline.kaplanMeierMedianCycleMs, null);
  assert.deepEqual(baseline.includedCaseIds, ["A"]);
});
