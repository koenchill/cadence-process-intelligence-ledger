import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINE_VERSION, type NormalizedEvent } from "@cadence/domain";
import { CENSORING_POLICY } from "@cadence/evidence";
import {
  agreeErrorBand,
  getBaselineSignoff,
  latestErrorBand,
  listExpectedRepeats,
  recordBaselineSignoff,
  recordCandidateFinding,
  replaceExpectedRepeats,
} from "../src/signoff.ts";
import { createStore, openDatabase, type CreateDatasetInput } from "../src/store.ts";

function row(
  caseId: string,
  activity: string,
  start: string,
  end: string,
  caseStatus: "open" | "closed" = "closed",
): NormalizedEvent {
  return { caseId, activity, startedAt: start, completedAt: end, caseStatus };
}

function input(): CreateDatasetInput {
  return {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    actorId: "owner-a",
    name: "Vendor approval",
    windowStart: "2026-01-01T00:00:00.000Z",
    windowEnd: "2026-01-02T00:00:00.000Z",
    calendar: { kind: "24x7" },
    events: [
      row("A", "Review", "2026-01-01T00:00:00.000Z", "2026-01-01T01:00:00.000Z"),
      row("A", "Review", "2026-01-01T02:00:00.000Z", "2026-01-01T03:00:00.000Z"),
      row("A", "Approve", "2026-01-01T04:00:00.000Z", "2026-01-01T05:00:00.000Z"),
      row("B", "Approve", "2026-01-01T00:00:00.000Z", "2026-01-01T01:00:00.000Z"),
      row("B", "Approve", "2026-01-01T01:00:00.000Z", "2026-01-01T02:00:00.000Z"),
    ],
    uploadedBytes: 100,
    engineVersion: ENGINE_VERSION,
    createdAt: "2026-01-02T12:00:00.000Z",
  };
}

test("the owner signs one baseline and confirms only a current top candidate", () => {
  const dir = mkdtempSync(join(tmpdir(), "cadence-signoff-"));
  const db = openDatabase(join(dir, "pilot.sqlite"));
  const created = createStore(db).create(input());
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const datasetId = created.dataset.id;

  assert.equal(recordBaselineSignoff(db, "tenant-b", "owner-a", datasetId, "2026-01-03T00:00:00.000Z").ok, false);
  const signed = recordBaselineSignoff(db, "tenant-a", "owner-a", datasetId, "2026-01-03T00:00:00.000Z");
  assert.equal(signed.ok, true);
  if (!signed.ok) return;
  assert.equal(signed.signoff.censoringPolicy, CENSORING_POLICY);
  assert.equal(signed.signoff.engineVersion, ENGINE_VERSION);
  assert.equal(signed.signoff.calendarJson, JSON.stringify({ kind: "24x7" }));
  assert.equal(recordBaselineSignoff(db, "tenant-a", "owner-a", datasetId, "2026-01-04T00:00:00.000Z").ok, false);
  assert.equal(getBaselineSignoff(db, "tenant-a", "owner-a", datasetId)?.signedAt, "2026-01-03T00:00:00.000Z");

  assert.equal(recordCandidateFinding(db, "tenant-a", "owner-a", datasetId, "Vendor", "policy_wait", "2026-01-03T00:00:00.000Z").ok, false);
  const finding = recordCandidateFinding(db, "tenant-a", "owner-a", datasetId, "Approve", "confirmed_constraint", "2026-01-03T00:00:00.000Z");
  assert.equal(finding.ok, true);
  if (!finding.ok) return;
  assert.equal(finding.confirmationShare, 0.5);
  assert.equal(
    recordCandidateFinding(db, "tenant-a", "owner-a", datasetId, "Approve", "other", "2026-01-04T00:00:00.000Z").ok,
    false,
  );

  assert.equal(replaceExpectedRepeats(db, "tenant-a", "owner-a", datasetId, ["Missing"], "2026-01-03T00:00:00.000Z").ok, false);
  assert.equal(replaceExpectedRepeats(db, "tenant-a", "owner-a", datasetId, ["Approve"], "2026-01-03T00:00:00.000Z").ok, true);
  assert.deepEqual(listExpectedRepeats(db, "tenant-a", "owner-a", datasetId), ["Approve"]);
  assert.equal(replaceExpectedRepeats(db, "tenant-a", "owner-a", datasetId, [], "2026-01-04T00:00:00.000Z").ok, true);
  assert.deepEqual(listExpectedRepeats(db, "tenant-a", "owner-a", datasetId), []);

  agreeErrorBand(db, "tenant-a", "owner-a", { medianMs: 60_000, p95Ms: 120_000, slaFraction: 0.05 }, "2026-01-03T00:00:00.000Z");
  agreeErrorBand(db, "tenant-a", "owner-a", { medianMs: 30_000, p95Ms: 60_000, slaFraction: 0.02 }, "2026-01-04T00:00:00.000Z");
  assert.equal(latestErrorBand(db, "tenant-a", "owner-a")?.medianMs, 30_000);
  assert.equal(latestErrorBand(db, "tenant-a", "owner-b"), null);
  assert.throws(() => agreeErrorBand(db, "tenant-a", "owner-a", { medianMs: 1.5, p95Ms: 0, slaFraction: 0 }, "2026-01-05T00:00:00.000Z"));
  db.close();
});
