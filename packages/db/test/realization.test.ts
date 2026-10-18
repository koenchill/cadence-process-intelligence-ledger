import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINE_VERSION, baselineHolds, cycleDistribution, type NormalizedEvent } from "@cadence/domain";
import { createCommitment } from "../src/commitments.ts";
import { listRealizations, recordRealization } from "../src/realizations.ts";
import { agreeErrorBand } from "../src/signoff.ts";
import { createStore, openDatabase, type CreateDatasetInput } from "../src/store.ts";

const key = Buffer.alloc(32, 5);
const slaMs = 7_200_000;

test("an approved scenario keeps two append-only cycles and rejects an overlapping window", () => {
  const db = openDatabase(join(mkdtempSync(join(tmpdir(), "cadence-realization-")), "pilot.sqlite"));
  const store = createStore(db);
  const baseline = store.create(dataset("baseline", "2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z"));
  assert.equal(baseline.ok, true);
  if (!baseline.ok) return;
  assert.equal(
    createCommitment(db, {
      tenantId: "tenant-a",
      ownerId: "owner-a",
      actorId: "owner-a",
      scenarioId: "scenario-1",
      datasetId: baseline.dataset.id,
      scenario: {
        activity: "Fulfill",
        adoption: 1,
        waitingReduction: 0,
        executionReduction: 0,
        seed: "primary",
        hash: "sha256-uint64-v1",
      },
      cases: [],
      review: { state: "approved", selfReview: false },
      key,
      createdAt: "2026-01-02T00:00:00.000Z",
      saltHex: "33".repeat(32),
    }).ok,
    true,
  );
  const predicted = cycleDistribution(baseline.dataset.events, { kind: "24x7" }, slaMs);
  const prediction = {
    engineVersion: ENGINE_VERSION,
    medianMs: predicted.medianMs,
    p95Ms: predicted.p95Ms,
    slaFraction: predicted.slaAttainment,
  };
  const firstDataset = store.create(dataset("cycle-1", "2026-01-02T00:00:00.000Z", "2026-01-03T00:00:00.000Z"));
  const secondDataset = store.create(dataset("cycle-2", "2026-01-03T00:00:00.000Z", "2026-01-04T00:00:00.000Z"));
  assert.equal(firstDataset.ok && secondDataset.ok, true);
  if (!firstDataset.ok || !secondDataset.ok) return;

  assert.equal(
    recordRealization(db, {
      tenantId: "tenant-a",
      ownerId: "owner-a",
      scenarioId: "scenario-1",
      datasetId: firstDataset.dataset.id,
      predicted: prediction,
      slaMs,
      recordedAt: "2026-01-03T00:00:00.000Z",
    }).ok,
    false,
  );
  agreeErrorBand(db, "tenant-a", "owner-a", { medianMs: 0, p95Ms: 0, slaFraction: 0 }, "2026-01-02T00:00:00.000Z");
  const first = recordRealization(db, {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    scenarioId: "scenario-1",
    datasetId: firstDataset.dataset.id,
    predicted: prediction,
    slaMs,
    recordedAt: "2026-01-03T00:00:00.000Z",
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.report.actual.medianMs, 7_200_000);
  assert.equal(first.report.withinBand, true);
  assert.equal(first.report.cash, null);
  assert.equal(first.report.fte, null);
  assert.equal(
    recordRealization(db, {
      tenantId: "tenant-b",
      ownerId: "owner-a",
      scenarioId: "scenario-1",
      datasetId: firstDataset.dataset.id,
      predicted: prediction,
      slaMs,
      recordedAt: "2026-01-03T00:00:00.000Z",
    }).ok,
    false,
  );
  assert.equal(
    recordRealization(db, {
      tenantId: "tenant-a",
      ownerId: "owner-a",
      scenarioId: "missing",
      datasetId: secondDataset.dataset.id,
      predicted: prediction,
      slaMs,
      recordedAt: "2026-01-04T00:00:00.000Z",
    }).ok,
    false,
  );

  const overlap = store.create(dataset("overlap", "2026-01-02T12:00:00.000Z", "2026-01-03T12:00:00.000Z"));
  assert.equal(overlap.ok, true);
  if (!overlap.ok) return;
  const rejected = recordRealization(db, {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    scenarioId: "scenario-1",
    datasetId: overlap.dataset.id,
    predicted: prediction,
    slaMs,
    recordedAt: "2026-01-03T12:00:00.000Z",
  });
  assert.equal(rejected.ok, false);
  if (rejected.ok) return;
  assert.equal(rejected.reason, "overlap");

  const second = recordRealization(db, {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    scenarioId: "scenario-1",
    datasetId: secondDataset.dataset.id,
    predicted: prediction,
    slaMs,
    recordedAt: "2026-01-04T00:00:00.000Z",
  });
  assert.equal(second.ok, true);
  const cycles = listRealizations(db, "tenant-a", "owner-a", "scenario-1");
  assert.equal(cycles.length, 2);
  assert.equal(cycles[0]?.error.medianMs, 0);
  assert.equal(baselineHolds(cycles), true);
  assert.equal(
    recordRealization(db, {
      tenantId: "tenant-a",
      ownerId: "owner-a",
      scenarioId: "scenario-1",
      datasetId: secondDataset.dataset.id,
      predicted: { ...prediction, engineVersion: "0.0.0" },
      slaMs,
      recordedAt: "2026-01-05T00:00:00.000Z",
    }).ok,
    false,
  );
  db.close();
});

function dataset(name: string, windowStart: string, windowEnd: string): CreateDatasetInput {
  const startMs = Date.parse(windowStart);
  const row = (caseId: string, hours: number): NormalizedEvent => ({
    caseId,
    activity: "Fulfill",
    startedAt: windowStart,
    completedAt: new Date(startMs + hours * 3_600_000).toISOString(),
    caseStatus: "closed",
  });
  return {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    actorId: "owner-a",
    name,
    windowStart,
    windowEnd,
    calendar: { kind: "24x7" },
    events: [row("A", 1), row("B", 3)],
    uploadedBytes: 100,
    engineVersion: ENGINE_VERSION,
    createdAt: windowEnd,
  };
}
