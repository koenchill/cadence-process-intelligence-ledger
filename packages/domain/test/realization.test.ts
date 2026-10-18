import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ENGINE_VERSION, type NormalizedEvent } from "../src/index.ts";
import {
  DEFERRED_ANALYSIS,
  ObservationWindowError,
  UNSET_FINANCE,
  baselineHolds,
  buildRealizationReport,
  cycleDistribution,
} from "../src/index.ts";

const calendar = { kind: "24x7" } as const;
const slaMs = 7_200_000;

test("two non-overlapping cycles report prediction error, and cash and FTE stay unset", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0003-realization.md"), "utf8");
  for (const phrase of [
    "A realization compares predicted and actual median, p95, and SLA attainment.",
    "Cash and FTE stay unset.",
    "Simulation, document extraction, and resource calendars stay deferred.",
  ]) {
    assert.equal(adr.includes(phrase), true, phrase);
  }
  assert.deepEqual(DEFERRED_ANALYSIS, ["simulation", "document_extraction", "resource_calendars"]);
  assert.deepEqual(UNSET_FINANCE, { cash: null, fte: null });

  const actual = cycleDistribution(events("2026-01-01T00:00:00.000Z"), calendar, slaMs);
  assert.equal(actual.medianMs, 7_200_000);
  assert.equal(actual.p95Ms, 10_440_000);
  assert.equal(actual.slaAttainment, 0.5);
  const first = report("2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z", [], actual);
  assert.equal(first.error.medianMs, 0);
  assert.equal(first.error.p95Ms, 0);
  assert.equal(first.error.slaFraction, 0);
  assert.equal(first.withinBand, true);
  assert.equal(first.cash, null);
  assert.equal(first.fte, null);
  assert.equal(baselineHolds([first]), false);

  const second = report("2026-01-02T00:00:00.000Z", "2026-01-03T00:00:00.000Z", [first.window], actual);
  assert.equal(baselineHolds([first, second]), true);
  assert.throws(
    () => report("2026-01-01T12:00:00.000Z", "2026-01-02T12:00:00.000Z", [first.window], actual),
    (error: unknown) => error instanceof ObservationWindowError && error.reason === "overlap",
  );
  assert.throws(
    () =>
      buildRealizationReport({
        engineVersion: ENGINE_VERSION,
        predicted: actual,
        actualEvents: events("2026-01-01T00:00:00.000Z"),
        calendar,
        slaMs,
        windowStart: "",
        windowEnd: "2026-01-02T00:00:00.000Z",
        priorWindows: [],
        band: { medianMs: 0, p95Ms: 0, slaFraction: 0 },
      }),
    (error: unknown) => error instanceof ObservationWindowError && error.reason === "undeclared",
  );
  assert.throws(
    () => report("2026-01-02T00:00:00.000Z", "2026-01-01T00:00:00.000Z", [], actual),
    (error: unknown) => error instanceof ObservationWindowError && error.reason === "invalid",
  );
});

function report(
  windowStart: string,
  windowEnd: string,
  priorWindows: { start: string; end: string }[],
  predicted: { medianMs: number | null; p95Ms: number | null; meanMs: number | null; slaAttainment: number | null },
) {
  return buildRealizationReport({
    engineVersion: ENGINE_VERSION,
    predicted,
    actualEvents: events(windowStart),
    calendar,
    slaMs,
    windowStart,
    windowEnd,
    priorWindows,
    band: { medianMs: 0, p95Ms: 0, slaFraction: 0 },
  });
}

function events(start: string): NormalizedEvent[] {
  const startMs = Date.parse(start);
  const row = (caseId: string, hours: number): NormalizedEvent => ({
    caseId,
    activity: "Fulfill",
    startedAt: start,
    completedAt: new Date(startMs + hours * 3_600_000).toISOString(),
    caseStatus: "closed",
  });
  return [row("A", 1), row("B", 3)];
}
