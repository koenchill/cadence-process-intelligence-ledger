import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ENGINE_VERSION, type NormalizedEvent } from "@cadence/domain";
import { recordAnalysis } from "../src/analyses.ts";
import { exportDatabaseFile, restoreDatabase } from "../src/backup.ts";
import { compareCanonical, POSTGRES_RLS_SQL, readCanonical, RLS_TABLES } from "../src/canonical.ts";
import { createCommitment } from "../src/commitments.ts";
import { applyMigration, appliedMigrations, codeRollback, type Migration } from "../src/migrate.ts";
import { recordBaselineSignoff, recordCandidateFinding } from "../src/signoff.ts";
import { createStore, openDatabase, type CreateDatasetInput } from "../src/store.ts";

const EXPAND: Migration = {
  id: "items.expand",
  phase: "expand",
  requires: [],
  sql: "ALTER TABLE items ADD COLUMN notes TEXT",
};
const MIGRATE: Migration = {
  id: "items.migrate",
  phase: "migrate",
  requires: ["items.expand"],
  sql: "UPDATE items SET notes = '' WHERE notes IS NULL",
};
const CONTRACT: Migration = {
  id: "items.contract",
  phase: "contract",
  requires: ["items.expand", "items.migrate"],
  sql: "ALTER TABLE items DROP COLUMN notes",
};

test("a code rollback does not restore a column a contract migration dropped", () => {
  const db = new DatabaseSync(join(mkdtempSync(join(tmpdir(), "cadence-migrate-")), "pilot.sqlite"));
  db.exec("CREATE TABLE items (id TEXT PRIMARY KEY)");
  assert.throws(() => applyMigration(db, CONTRACT, 1), /requires items.expand/);
  applyMigration(db, EXPAND, 1);
  applyMigration(db, EXPAND, 2);
  db.prepare(`INSERT INTO items (id, notes) VALUES ('1', 'kept')`).run();
  db.prepare(`INSERT INTO items (id, notes) VALUES ('2', NULL)`).run();
  const rolled = codeRollback(db, "deploy-1", 3);
  assert.deepEqual(rolled.reversedMigrations, []);
  assert.equal((db.prepare(`SELECT notes FROM items WHERE id = '1'`).get() as { notes: string }).notes, "kept");
  applyMigration(db, MIGRATE, 4);
  assert.equal((db.prepare(`SELECT notes FROM items WHERE id = '2'`).get() as { notes: string }).notes, "");
  applyMigration(db, CONTRACT, 5);
  codeRollback(db, "deploy-2", 6);
  const names = (db.prepare(`SELECT name FROM pragma_table_info('items')`).all() as { name: string }[]).map((row) => row.name);
  assert.deepEqual(names, ["id"]);
  assert.deepEqual(
    appliedMigrations(db).map((row) => row.id),
    ["items.expand", "items.migrate", "items.contract"],
  );
  db.close();
});

test("a failed statement leaves no ledger row and no partial table", () => {
  const drill = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/rollback-drill.md"), "utf8");
  assert.equal(drill.includes("A failed statement leaves no ledger row and no partial table."), true);
  const db = new DatabaseSync(join(mkdtempSync(join(tmpdir(), "cadence-partial-")), "pilot.sqlite"));
  const partial: Migration = {
    id: "items.partial",
    phase: "expand",
    requires: [],
    sql: "CREATE TABLE partial_items (id TEXT PRIMARY KEY); INSERT INTO missing_table (id) VALUES ('x');",
  };
  assert.throws(() => applyMigration(db, partial, 1));
  assert.deepEqual(appliedMigrations(db), []);
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'partial_items'`).all();
  assert.deepEqual(tables, []);
  db.close();
});

test("a new analysis and a restore leave commitment bytes, salts, and reviews unchanged", () => {
  const dir = mkdtempSync(join(tmpdir(), "cadence-canonical-"));
  const source = join(dir, "pilot.sqlite");
  const restored = join(dir, "restored.sqlite");
  const key = randomBytes(32);
  const db = openDatabase(source);
  const created = createStore(db).create(dataset());
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const datasetId = created.dataset.id;
  assert.equal(recordBaselineSignoff(db, "tenant-a", "owner-a", datasetId, "2026-01-03T00:00:00.000Z").ok, true);
  assert.equal(
    recordCandidateFinding(db, "tenant-a", "owner-a", datasetId, "Approve", "confirmed_constraint", "2026-01-03T00:00:00.000Z").ok,
    true,
  );
  const committed = createCommitment(db, {
    tenantId: "tenant-a",
    ownerId: "owner-a",
    actorId: "owner-a",
    scenarioId: "scenario-1",
    datasetId,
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
  const before = readCanonical(db);
  db.close();

  const backup = exportDatabaseFile(source, key, "weekly-2026-10-17");
  const live = openDatabase(source);
  const first = recordAnalysis(live, {
    tenantId: "tenant-a",
    datasetId,
    engineVersion: ENGINE_VERSION,
    resultJson: "{\"medianMs\":1}",
    createdAt: "2026-02-02T00:00:00.000Z",
  });
  const duplicate = recordAnalysis(live, {
    tenantId: "tenant-a",
    datasetId,
    engineVersion: ENGINE_VERSION,
    resultJson: "{\"medianMs\":2}",
    createdAt: "2026-02-03T00:00:00.000Z",
  });
  const next = recordAnalysis(live, {
    tenantId: "tenant-a",
    datasetId,
    engineVersion: "1.1.0",
    resultJson: "{\"medianMs\":3}",
    createdAt: "2026-02-04T00:00:00.000Z",
  });
  assert.equal(first.ok, true);
  assert.equal(duplicate.ok, false);
  assert.equal(next.ok, true);
  assert.deepEqual(compareCanonical(before, readCanonical(live)), { equal: true });
  assert.equal(readCanonical(live).commitments[0]?.digest, committed.commitment.digest);
  live.close();

  restoreDatabase(backup, key, "weekly-2026-10-17", restored);
  const recovered = openDatabase(restored);
  assert.deepEqual(compareCanonical(before, readCanonical(recovered)), { equal: true });
  recovered.close();
});

test("the PostgreSQL policy isolates every business table and does not bypass row security", () => {
  assert.equal(POSTGRES_RLS_SQL.includes("BYPASSRLS"), false);
  assert.equal(POSTGRES_RLS_SQL.includes("CREATE ROLE cadence_app LOGIN;"), true);
  for (const table of RLS_TABLES) {
    assert.equal(POSTGRES_RLS_SQL.includes(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;`), true, table);
    assert.equal(POSTGRES_RLS_SQL.includes(`tenant_id = current_setting('cadence.tenant_id', false)`), true);
  }
});

function dataset(): CreateDatasetInput {
  const row = (caseId: string, activity: string, start: string, end: string): NormalizedEvent => ({
    caseId,
    activity,
    startedAt: start,
    completedAt: end,
    caseStatus: "closed",
  });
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
