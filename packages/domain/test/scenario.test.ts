import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { ADOPTION_HASH, adoptionUnit } from "../src/adoption.ts";
import { buildScenario } from "../src/scenario.ts";
import { zonedCivilToUtc } from "../src/time.ts";
import type { BusinessCalendar, NormalizedEvent } from "../src/types.ts";

const HOUR = 3_600_000;

function stamp(hours: number): string {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + hours * HOUR).toISOString();
}

function span(caseId: string, activity: string, startHour: number, endHour: number): NormalizedEvent {
  return {
    caseId,
    activity,
    startedAt: stamp(startHour),
    completedAt: stamp(endHour),
    caseStatus: "closed",
  };
}

const fullRemoval = {
  activity: "B",
  adoption: 1,
  waitingReduction: 1,
  executionReduction: 1,
  slaMs: 5 * HOUR,
};

test("adoption hash is sha256 of the seed, a separator, and the case id", () => {
  const digest = createHash("sha256").update("primary\u001fcase-1").digest();
  const expected = Number(digest.readBigUInt64BE(0)) / 2 ** 64;
  assert.equal(ADOPTION_HASH, "sha256-uint64-v1");
  assert.equal(adoptionUnit("case-1", "primary"), expected);
  assert.ok(expected >= 0 && expected < 1);
});

test("per-case recomputation changes median, p95, and SLA together", () => {
  const events = [
    span("C1", "A", 0, 2),
    span("C1", "B", 4, 6),
    span("C2", "A", 0, 4),
    span("C2", "B", 0, 4),
  ];
  const result = buildScenario(events, { kind: "24x7" }, fullRemoval);
  const first = result.cases.find((item) => item.caseId === "C1");
  const second = result.cases.find((item) => item.caseId === "C2");
  assert.equal(first?.criticalWaitingMs, 2 * HOUR);
  assert.equal(first?.criticalExecutionMs, 2 * HOUR);
  assert.equal(first?.modeledCycleMs, 2 * HOUR);
  assert.equal(second?.criticalExecutionMs, 0);
  assert.equal(second?.modeledCycleMs, 4 * HOUR);
  assert.equal(result.baseline.medianMs, 5 * HOUR);
  assert.equal(result.modeled.medianMs, 3 * HOUR);
  assert.equal(result.medianImprovementMs, 2 * HOUR);
  assert.equal(result.baseline.slaAttainment, 0.5);
  assert.equal(result.modeled.slaAttainment, 1);
  assert.equal(result.sensitivity.inconclusive, false);
  assert.equal(result.engineVersion, "1.0.0");
});

test("overlapping execution is not removed", () => {
  const result = buildScenario(
    [span("C1", "A", 0, 10), span("C1", "B", 6, 10)],
    { kind: "24x7" },
    fullRemoval,
  );
  assert.equal(result.cases[0]?.criticalExecutionMs, 0);
  assert.equal(result.cases[0]?.criticalWaitingMs, 0);
  assert.equal(result.medianImprovementMs, 0);
  assert.equal(result.sensitivity.inconclusive, true);
});

test("a zero improvement band is inconclusive", () => {
  const result = buildScenario(
    [span("C1", "B", 4, 6)],
    { kind: "24x7" },
    { ...fullRemoval, adoption: 0 },
  );
  assert.equal(result.cases[0]?.adopted, false);
  assert.equal(result.sensitivity.inconclusive, true);
});

test("the hash selects a stable share of cases", () => {
  const events = [span("A", "B", 0, 2), span("B", "B", 0, 2)];
  const unitA = adoptionUnit("A", "primary");
  const unitB = adoptionUnit("B", "primary");
  const result = buildScenario(events, { kind: "24x7" }, { ...fullRemoval, adoption: (unitA + unitB) / 2, executionReduction: 0 });
  const adopted = result.cases.filter((item) => item.adopted).map((item) => item.caseId);
  assert.deepEqual(adopted, [unitA < unitB ? "A" : "B"]);
});

test("the scaled mean reduces every case by the adoption fraction", () => {
  const events = [span("C1", "A", 0, 2), span("C1", "B", 4, 6), span("C2", "A", 0, 4), span("C2", "B", 0, 4)];
  const result = buildScenario(events, { kind: "24x7" }, { ...fullRemoval, adoption: 0.5, executionReduction: 0 });
  assert.equal(result.scaledMeanCycleMs, Math.round((5 * HOUR + 4 * HOUR) / 2));
});

test("a larger remaining wait becomes the downstream candidate", () => {
  const events = [span("X", "Work", 0, 1), span("X", "B", 3, 4), span("Y", "Work", 0, 1), span("Y", "C", 4, 5)];
  const result = buildScenario(events, { kind: "24x7" }, { ...fullRemoval, executionReduction: 0 });
  assert.equal(result.downstreamCandidate, "C");
});

test("business-calendar waiting skips the weekend", () => {
  const calendar: BusinessCalendar = {
    kind: "business",
    timeZone: "America/New_York",
    workingDays: [1, 2, 3, 4, 5],
    startMinute: 9 * 60,
    endMinute: 17 * 60,
    holidays: [],
  };
  const events = [civil("P", "Prep", "2026-01-02", "16:00", "17:00"), civil("P", "Approve", "2026-01-05", "10:00", "11:00")];
  const result = buildScenario(events, calendar, { ...fullRemoval, activity: "Approve", executionReduction: 0 });
  assert.equal(result.cases[0]?.criticalWaitingMs, HOUR);
  assert.equal(result.cases[0]?.modeledCycleMs, result.cases[0]!.cycleMs - HOUR);
});

test("open cases stay out of the scenario population", () => {
  const result = buildScenario(
    [{ ...span("C1", "B", 0, 2), caseStatus: "open" }],
    { kind: "24x7" },
    fullRemoval,
  );
  assert.deepEqual(result.cases, []);
  assert.equal(result.sensitivity.inconclusive, true);
});

test("reductions outside zero to one are rejected", () => {
  assert.throws(
    () => buildScenario([], { kind: "24x7" }, { ...fullRemoval, waitingReduction: 1.2 }),
    RangeError,
  );
});

function civil(caseId: string, activity: string, day: string, start: string, end: string): NormalizedEvent {
  const [year, month, date] = day.split("-").map(Number);
  const [startHour, startMinute] = start.split(":").map(Number);
  const [endHour, endMinute] = end.split(":").map(Number);
  if (
    year === undefined ||
    month === undefined ||
    date === undefined ||
    startHour === undefined ||
    startMinute === undefined ||
    endHour === undefined ||
    endMinute === undefined
  ) {
    throw new Error("bad civil time");
  }
  return {
    caseId,
    activity,
    startedAt: new Date(zonedCivilToUtc(year, month, date, startHour, startMinute, 0, 0, "America/New_York")).toISOString(),
    completedAt: new Date(zonedCivilToUtc(year, month, date, endHour, endMinute, 0, 0, "America/New_York")).toISOString(),
    caseStatus: "closed",
  };
}
