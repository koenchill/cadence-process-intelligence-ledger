import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { decideReview } from "../packages/auth/src/review.ts";
import {
  ENGINE_VERSION,
  baselineHolds,
  buildBaseline,
  buildRealizationReport,
  buildScenario,
  validateImport,
} from "../packages/domain/src/index.ts";
import { buildEvidence } from "../packages/evidence/src/snapshot.ts";
import { decideAction, dispatchAction, openOutbox, submitAction } from "../packages/outbox/src/index.ts";

const HOUR = 3_600_000;

function at(hours: number): string {
  return new Date(Date.UTC(2026, 0, 5, 0, 0, 0) + hours * HOUR).toISOString();
}

export type WalkthroughReport = {
  acceptedEvents: number;
  rejectedEvents: number;
  baselineMedianMs: number | null;
  modeledMedianMs: number | null;
  selfReview: "denied";
  digest: string;
  ticketId: string;
  ticketCreates: number;
  baselineHolds: boolean;
  cash: null;
  fte: null;
};

/** One event log through import, scenario, review, one ticket, and two realization windows. */
export function runWalkthrough(): WalkthroughReport {
  const imported = validateImport(
    [
      { caseId: "C1", activity: "Receive", startedAt: at(0), completedAt: at(2), caseStatus: "closed" },
      { caseId: "C1", activity: "Approve", startedAt: at(4), completedAt: at(6), caseStatus: "closed" },
      { caseId: "C2", activity: "Receive", startedAt: at(0), completedAt: at(4), caseStatus: "closed" },
      { caseId: "C2", activity: "Approve", startedAt: at(0), completedAt: at(4), caseStatus: "closed" },
      { caseId: "", activity: "Approve", startedAt: at(0), completedAt: at(1), caseStatus: "closed" },
    ],
    { windowStart: at(0), windowEnd: at(48) },
  );
  assert.equal(imported.engineVersion, ENGINE_VERSION);
  assert.equal(imported.rejectedCount, 1);
  assert.equal(imported.events.length, 4);

  const calendar = { kind: "24x7" as const };
  const baseline = buildBaseline(imported.events, imported.windowEnd, calendar);
  const scenario = buildScenario(imported.events, calendar, {
    activity: "Approve",
    adoption: 1,
    waitingReduction: 1,
    executionReduction: 1,
    slaMs: 5 * HOUR,
  });
  assert.equal(scenario.engineVersion, ENGINE_VERSION);
  assert.equal(scenario.baseline.medianMs, 5 * HOUR);
  assert.equal(scenario.modeled.medianMs, 3 * HOUR);
  assert.equal(baseline.engineVersion, ENGINE_VERSION);

  const selfReview = decideReview({ roles: ["reviewer"], preparer: "ada", reviewer: "ada" });
  assert.equal(selfReview.allowed, false);
  if (!selfReview.allowed) assert.equal(selfReview.reason, "self_review");
  const review = decideReview({ roles: ["reviewer"], preparer: "ada", reviewer: "bao" });
  assert.equal(review.allowed, true);

  const evidence = buildEvidence({
    engineVersion: scenario.engineVersion,
    datasetDigest: createHash("sha256").update("walkthrough-dataset").digest("hex"),
    calendar,
    scenario: {
      activity: scenario.activity,
      adoption: scenario.adoption,
      waitingReduction: scenario.waitingReduction,
      executionReduction: scenario.executionReduction,
      seed: scenario.seed,
      hash: scenario.hash,
    },
    cases: scenario.cases.map((item) => ({
      caseId: item.caseId,
      cycleMs: item.cycleMs,
      modeledCycleMs: item.modeledCycleMs,
      adopted: item.adopted,
    })),
    review: { state: "approved", selfReview: false },
    createdAt: at(48),
    saltHex: "ab".repeat(32),
  });
  assert.equal(evidence.digest.length, 64);
  assert.equal(JSON.stringify(evidence).includes("C1"), true);

  const db = openOutbox(join(mkdtempSync(join(tmpdir(), "cadence-walkthrough-")), "outbox.sqlite"));
  const body = {
    scenarioId: "scenario-approve",
    analysisState: "approved" as const,
    context: "Shorten the approval wait",
    evidenceLink: "/evidence/scenario-approve",
  };
  const nowMs = Date.parse(at(49));
  const submitted = submitAction(db, {
    tenantId: "tenant-a",
    idempotencyKey: "ticket-1",
    body,
    sourceQualityAccepted: true,
    nowMs,
  });
  assert.equal(submitted.ok, true);
  const replayed = submitAction(db, {
    tenantId: "tenant-a",
    idempotencyKey: "ticket-1",
    body,
    sourceQualityAccepted: true,
    nowMs,
  });
  assert.equal(replayed.ok, true);
  if (replayed.ok) assert.equal(replayed.replayed, true);
  const authorized = decideAction(db, {
    tenantId: "tenant-a",
    idempotencyKey: "ticket-1",
    roles: ["process_owner"],
    decision: "approved",
  });
  assert.equal(authorized.ok, true);
  let creates = 0;
  const adapter = {
    create() {
      creates += 1;
      return { ticketId: "CHG001" };
    },
  };
  const dispatched = dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "ticket-1", adapter });
  const retried = dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "ticket-1", adapter });
  assert.equal(dispatched.ok, true);
  assert.equal(retried.ok, true);
  if (!dispatched.ok || !retried.ok) throw new Error("ticket dispatch failed");
  assert.equal(creates, 1);
  assert.equal(retried.created, false);
  assert.equal(retried.ticketId, dispatched.ticketId);

  const band = { medianMs: 48 * HOUR, p95Ms: 48 * HOUR, slaFraction: 1 };
  const first = buildRealizationReport({
    engineVersion: scenario.engineVersion,
    predicted: scenario.modeled,
    actualEvents: imported.events,
    calendar,
    slaMs: 5 * HOUR,
    windowStart: at(100),
    windowEnd: at(148),
    priorWindows: [],
    band,
  });
  const second = buildRealizationReport({
    engineVersion: scenario.engineVersion,
    predicted: scenario.modeled,
    actualEvents: imported.events,
    calendar,
    slaMs: 5 * HOUR,
    windowStart: at(148),
    windowEnd: at(196),
    priorWindows: [first.window],
    band,
  });
  assert.equal(first.cash, null);
  assert.equal(first.fte, null);
  assert.equal(baselineHolds([first]), false);
  assert.equal(baselineHolds([first, second]), first.withinBand && second.withinBand);

  return {
    acceptedEvents: imported.events.length,
    rejectedEvents: imported.rejectedCount,
    baselineMedianMs: scenario.baseline.medianMs,
    modeledMedianMs: scenario.modeled.medianMs,
    selfReview: "denied",
    digest: evidence.digest,
    ticketId: dispatched.ticketId,
    ticketCreates: creates,
    baselineHolds: baselineHolds([first, second]),
    cash: null,
    fte: null,
  };
}

const isDirectRun = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  const report = runWalkthrough();
  console.log(JSON.stringify(report, null, 2));
}
