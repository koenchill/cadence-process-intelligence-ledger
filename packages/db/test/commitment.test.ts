import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINE_VERSION } from "@cadence/domain";
import { createCommitment, getCommitment } from "../src/commitments.ts";
import { createStore, openDatabase, type CreateDatasetInput } from "../src/store.ts";

const key = Buffer.alloc(32, 4);

function dataset(): CreateDatasetInput {
  return {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    actorId: "owner-a",
    name: "Vendor approval",
    windowStart: "2026-01-01T00:00:00.000Z",
    windowEnd: "2026-01-31T00:00:00.000Z",
    calendar: { kind: "24x7" },
    events: [],
    uploadedBytes: 1,
    engineVersion: ENGINE_VERSION,
    createdAt: "2026-01-31T12:00:00.000Z",
  };
}

test("a commitment keeps its salt and digest after the dataset is deleted", () => {
  const dir = mkdtempSync(join(tmpdir(), "cadence-evidence-"));
  const db = openDatabase(join(dir, "pilot.sqlite"));
  const store = createStore(db);
  const created = store.create(dataset());
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const committed = createCommitment(db, {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    actorId: "owner-a",
    scenarioId: "scenario-1",
    datasetId: created.dataset.id,
    scenario: {
      activity: "Approve",
      adoption: 1,
      waitingReduction: 1,
      executionReduction: 0,
      seed: "primary",
      hash: "sha256-uint64-v1",
    },
    cases: [],
    review: { state: "approved", selfReview: true },
    key,
    createdAt: "2026-02-01T00:00:00.000Z",
    saltHex: "22".repeat(32),
  });
  assert.equal(committed.ok, true);
  if (!committed.ok) return;
  assert.equal(createCommitment(db, {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    actorId: "owner-a",
    scenarioId: "scenario-1",
    datasetId: created.dataset.id,
    scenario: {
      activity: "Approve",
      adoption: 1,
      waitingReduction: 1,
      executionReduction: 0,
      seed: "primary",
      hash: "sha256-uint64-v1",
    },
    cases: [],
    review: { state: "approved", selfReview: true },
    key,
    createdAt: "2026-02-01T00:00:00.000Z",
  }).ok, false);
  assert.equal(getCommitment(db, "tenant-b", "owner-a", "scenario-1", key), null);
  assert.equal(store.delete("tenant-a", "owner-a", created.dataset.id, "owner-a", "2026-02-02T00:00:00.000Z").ok, true);
  const kept = getCommitment(db, "tenant-a", "owner-a", "scenario-1", key);
  assert.equal(kept?.digest, committed.commitment.digest);
  assert.equal(kept?.saltHex, "22".repeat(32));
  assert.equal(kept?.sourceDeleted, true);
  assert.equal(kept?.canonical.includes(created.dataset.digest), true);
  db.close();
});
