import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINE_VERSION, type NormalizedEvent } from "@cadence/domain";
import {
  BackupDecryptError,
  DELETED_DATA_BACKUP_NOTICE,
  exportDatabaseFile,
  restoreDatabase,
} from "../src/backup.ts";
import { createStore, openDatabase, type CreateDatasetInput } from "../src/store.ts";

function event(activity: string): NormalizedEvent {
  return {
    caseId: "case",
    activity,
    startedAt: "2026-01-02T15:00:00.000Z",
    completedAt: "2026-01-02T16:00:00.000Z",
    caseStatus: "closed",
  };
}

function input(): CreateDatasetInput {
  return {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    actorId: "owner-a",
    name: "Vendor approval",
    windowStart: "2026-01-01T00:00:00.000Z",
    windowEnd: "2026-01-31T00:00:00.000Z",
    calendar: { kind: "24x7" },
    events: [event("Approve"), event("Review")],
    uploadedBytes: 100,
    engineVersion: ENGINE_VERSION,
    createdAt: "2026-01-31T12:00:00.000Z",
  };
}

test("an encrypted export restores the dataset that was deleted afterward", () => {
  const dir = mkdtempSync(join(tmpdir(), "cadence-backup-"));
  const source = join(dir, "pilot.sqlite");
  const restored = join(dir, "restored.sqlite");
  const key = randomBytes(32);
  const backupId = "weekly-2026-10-17";

  const createdDb = openDatabase(source);
  const store = createStore(createdDb);
  const created = store.create(input());
  assert.equal(created.ok, true);
  if (!created.ok) return;
  createdDb.close();

  const backup = exportDatabaseFile(source, key, backupId);
  const live = openDatabase(source);
  const removed = createStore(live).delete("tenant-a", "owner-a", created.dataset.id, "owner-a", "2026-02-01T00:00:00.000Z");
  assert.equal(removed.ok, true);
  assert.equal(createStore(live).get("tenant-a", "owner-a", created.dataset.id), null);
  live.close();

  const drill = restoreDatabase(backup, key, backupId, restored);
  assert.equal(drill.method, "encrypted-export-v1");
  assert.equal(drill.productionPath, "d1-time-travel");
  assert.equal(Number.isFinite(drill.recoveryMs) && drill.recoveryMs >= 0 && drill.recoveryMs < 60_000, true);
  assert.equal(
    DELETED_DATA_BACKUP_NOTICE,
    "Deleted data stays in encrypted backups until those backups age out.",
  );

  const recovered = openDatabase(restored);
  const dataset = createStore(recovered).get("tenant-a", "owner-a", created.dataset.id);
  assert.equal(dataset?.digest, created.dataset.digest);
  assert.deepEqual(dataset?.events, input().events);
  recovered.close();

  const tampered = { ...backup, ciphertextHex: flip(backup.ciphertextHex) };
  assert.throws(() => restoreDatabase(tampered, key, backupId, join(dir, "tampered.sqlite")), BackupDecryptError);
  assert.throws(() => restoreDatabase(backup, randomBytes(32), backupId, join(dir, "wrong-key.sqlite")), BackupDecryptError);
  assert.throws(() => restoreDatabase(backup, key, "other-week", join(dir, "wrong-id.sqlite")), BackupDecryptError);
  assert.throws(() => restoreDatabase(backup, key, backupId, restored));
});

function flip(hex: string): string {
  const flipped = hex.startsWith("a") ? "b" : "a";
  return flipped + hex.slice(1);
}
