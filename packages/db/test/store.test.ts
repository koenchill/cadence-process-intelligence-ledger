import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINE_VERSION, type NormalizedEvent } from "@cadence/domain";
import { LIMITS } from "../src/limits.ts";
import { createStore, openDatabase, type CreateDatasetInput } from "../src/store.ts";

function event(activity: string, caseId = "case"): NormalizedEvent {
  return {
    caseId,
    activity,
    startedAt: "2026-01-02T15:00:00.000Z",
    completedAt: "2026-01-02T16:00:00.000Z",
    caseStatus: "closed",
  };
}

function input(overrides: Partial<CreateDatasetInput> = {}): CreateDatasetInput {
  return {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    actorId: "owner-a",
    name: "Vendor approval",
    windowStart: "2026-01-01T00:00:00.000Z",
    windowEnd: "2026-01-31T00:00:00.000Z",
    calendar: { kind: "24x7" },
    events: [event("Approve", "A"), event("Review", "A")],
    uploadedBytes: 100,
    engineVersion: ENGINE_VERSION,
    createdAt: "2026-01-31T12:00:00.000Z",
    ...overrides,
  };
}

function tempStore(limits = { ...LIMITS, maxChunkBytes: 180, maxDatasetsPerOwner: 2, maxEvents: 3, maxActivities: 2 }) {
  const dir = mkdtempSync(join(tmpdir(), "cadence-db-"));
  const db = openDatabase(join(dir, "pilot.sqlite"));
  return { db, store: createStore(db, limits) };
}

test("pilot ceilings stay at the revised plan defaults", () => {
  assert.equal(LIMITS.maxUploadBytes, 2 * 1024 * 1024);
  assert.equal(LIMITS.maxEvents, 5_000);
  assert.equal(LIMITS.maxActivities, 35);
  assert.equal(LIMITS.maxDatasetsPerOwner, 30);
  assert.ok(LIMITS.maxChunkBytes <= 256 * 1024);
});

test("a dataset round-trips events without exposing chunks", () => {
  const { db, store } = tempStore();
  const created = store.create(input());
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const loaded = store.get("tenant-a", "owner-a", created.dataset.id);
  assert.deepEqual(loaded?.events, input().events);
  assert.equal(store.get("tenant-b", "owner-a", created.dataset.id), null);
  assert.equal(store.get("tenant-a", "owner-b", created.dataset.id), null);
  assert.ok(store.chunkCount(created.dataset.id) >= 1);
  db.close();
});

test("limits reject oversized imports before a quota is taken", () => {
  const { db, store } = tempStore();
  assert.equal(store.create(input({ uploadedBytes: LIMITS.maxUploadBytes + 1 })).ok, false);
  assert.equal(store.create(input({ events: [event("a"), event("b"), event("c"), event("d")] })).ok, false);
  assert.equal(
    store.create(input({ events: [event("a"), event("b"), event("c", "other")] })).ok,
    false,
  );
  const created = store.create(input());
  assert.equal(created.ok, true);
  db.close();
});

test("the dataset quota is conditional and a delete leaves a tombstone", () => {
  const { db, store } = tempStore();
  const first = store.create(input({ name: "one" }));
  const second = store.create(input({ name: "two" }));
  const third = store.create(input({ name: "three" }));
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(third.ok, false);
  if (!third.ok) assert.equal(third.reason, "quota_exceeded");
  if (!first.ok) return;
  assert.equal(store.delete("tenant-a", "owner-b", first.dataset.id, "owner-b", "2026-02-01T00:00:00.000Z").ok, false);
  assert.ok(store.get("tenant-a", "owner-a", first.dataset.id));
  const removed = store.delete("tenant-a", "owner-a", first.dataset.id, "owner-a", "2026-02-01T00:00:00.000Z");
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.equal(removed.tombstone.digest, first.dataset.digest);
  assert.equal(removed.tombstone.actor, "owner-a");
  assert.equal(store.get("tenant-a", "owner-a", first.dataset.id), null);
  assert.equal(store.chunkCount(first.dataset.id), 0);
  const replacement = store.create(input({ name: "after-delete" }));
  assert.equal(replacement.ok, true);
  db.close();
});
