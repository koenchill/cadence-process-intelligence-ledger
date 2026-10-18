import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PUBLISHED_SAMPLE_REFERENCE,
  assertErrorBand,
  completionRate,
  confirmationShare,
  constraintCandidates,
  predictionError,
  reworkIncidence,
  variantsAndEdges,
  withinAgreedBand,
} from "../src/overview.ts";
import type { NormalizedEvent } from "../src/types.ts";

const DAY_MS = 86_400_000;

function row(
  caseId: string,
  activity: string,
  start: string,
  end: string,
  caseStatus: "open" | "closed" = "closed",
): NormalizedEvent {
  return { caseId, activity, startedAt: start, completedAt: end, caseStatus };
}

const events = [
  row("A", "Review", "2026-01-01T00:00:00.000Z", "2026-01-01T01:00:00.000Z"),
  row("A", "Review", "2026-01-01T02:00:00.000Z", "2026-01-01T03:00:00.000Z"),
  row("A", "Approve", "2026-01-01T04:00:00.000Z", "2026-01-01T05:00:00.000Z"),
  row("B", "Approve", "2026-01-01T00:00:00.000Z", "2026-01-01T01:00:00.000Z"),
  row("B", "Approve", "2026-01-01T01:00:00.000Z", "2026-01-01T02:00:00.000Z"),
  row("C", "Review", "2026-01-01T00:00:00.000Z", "2026-01-01T01:00:00.000Z", "open"),
];

test("completion, rework, variants, and waiting rank are hand-computable", () => {
  assert.equal(
    completionRate(events, "2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z", { kind: "24x7" }),
    2 / DAY_MS,
  );
  assert.equal(reworkIncidence(events, []).incidence, 2 / 3);
  const withExpected = reworkIncidence(events, ["Approve"]);
  assert.equal(withExpected.incidence, 1 / 3);
  assert.equal(withExpected.expectedRepeatCaseCount, 1);

  const paths = variantsAndEdges(events);
  assert.deepEqual(
    paths.variants.map((variant) => variant.activities),
    [
      ["Approve", "Approve"],
      ["Review"],
      ["Review", "Review", "Approve"],
    ],
  );
  assert.deepEqual(paths.edges, [
    { from: "Approve", to: "Approve", count: 1 },
    { from: "Review", to: "Approve", count: 1 },
    { from: "Review", to: "Review", count: 1 },
  ]);

  const candidates = constraintCandidates(events, { kind: "24x7" });
  assert.deepEqual(
    candidates.map((candidate) => candidate.activity),
    ["Approve", "Review"],
  );
  assert.equal(candidates[0]?.waitingMs, 3_600_000);
  assert.equal(candidates[0]?.waitingShare, 0.5);
  assert.equal(confirmationShare(candidates, [{ activity: "Approve", finding: "confirmed_constraint" }]), 0.5);
  assert.equal(confirmationShare([], []), null);
});

test("an agreed error band is required and has no default", () => {
  const error = predictionError(
    { medianMs: 100, p95Ms: 200, slaFraction: 0.75 },
    { medianMs: 120, p95Ms: 200, slaFraction: 0.25 },
  );
  assert.deepEqual(error, { medianMs: 20, p95Ms: 0, slaFraction: 0.5 });
  assert.equal(withinAgreedBand(error, { medianMs: 20, p95Ms: 0, slaFraction: 0.5 }), true);
  assert.equal(withinAgreedBand(error, { medianMs: 19, p95Ms: 0, slaFraction: 0.5 }), false);
  assert.equal(withinAgreedBand({ medianMs: null, p95Ms: 0, slaFraction: 0 }, { medianMs: 20, p95Ms: 0, slaFraction: 1 }), false);
  assert.throws(() => assertErrorBand({ medianMs: -1, p95Ms: 0, slaFraction: 0 }));
  assert.throws(() => assertErrorBand({ medianMs: 0, p95Ms: 0, slaFraction: 1.1 }));
});

test("published sample figures stay recorded and are not engine output", () => {
  assert.equal(PUBLISHED_SAMPLE_REFERENCE.eventLog, "absent");
  assert.equal(PUBLISHED_SAMPLE_REFERENCE.cases, 120);
  assert.equal(PUBLISHED_SAMPLE_REFERENCE.events, 738);
  assert.equal(PUBLISHED_SAMPLE_REFERENCE.medianCycleMs, Math.round(43.02 * 3_600_000));
  assert.equal(PUBLISHED_SAMPLE_REFERENCE.p95CycleMs, Math.round(58.78 * 3_600_000));
  assert.equal(PUBLISHED_SAMPLE_REFERENCE.slaAttainment, 0.6667);
  assert.equal(PUBLISHED_SAMPLE_REFERENCE.reworkIncidence, 0.15);
  assert.equal(PUBLISHED_SAMPLE_REFERENCE.vendorApprovalWaitingShare, 0.6962);
});
