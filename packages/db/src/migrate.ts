import type { DatabaseSync } from "node:sqlite";

export type MigrationPhase = "expand" | "migrate" | "contract";

export type Migration = {
  id: string;
  phase: MigrationPhase;
  requires: readonly string[];
  sql: string;
};

export type RollbackRecord = {
  deployId: string;
  reversedMigrations: readonly string[];
};

const LEDGER = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  phase TEXT NOT NULL CHECK (phase IN ('expand', 'migrate', 'contract')),
  applied_at_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS deploy_rollbacks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deploy_id TEXT NOT NULL,
  at_ms INTEGER NOT NULL
);
`;

/** Additive analysis rows. A new engine version inserts a row and does not rewrite a commitment. */
export const ANALYSIS_EXPAND: Migration = {
  id: "analyses.expand",
  phase: "expand",
  requires: [],
  sql: `
CREATE TABLE IF NOT EXISTS analyses (
  tenant_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, dataset_id, engine_version)
);`,
};

export const REALIZATION_EXPAND: Migration = {
  id: "realizations.expand",
  phase: "expand",
  requires: [],
  sql: `
CREATE TABLE IF NOT EXISTS realizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  predicted_median_ms INTEGER,
  predicted_p95_ms INTEGER,
  predicted_sla REAL,
  actual_median_ms INTEGER,
  actual_p95_ms INTEGER,
  actual_sla REAL,
  error_median_ms INTEGER,
  error_p95_ms INTEGER,
  error_sla REAL,
  within_band INTEGER NOT NULL CHECK (within_band IN (0, 1)),
  cash REAL CHECK (cash IS NULL),
  fte REAL CHECK (fte IS NULL),
  recorded_at TEXT NOT NULL
);`,
};

export function applyMigration(db: DatabaseSync, migration: Migration, atMs: number): void {
  db.exec(LEDGER);
  const applied = appliedIds(db);
  if (applied.has(migration.id)) return;
  for (const required of migration.requires) {
    if (!applied.has(required)) throw new Error(`migration ${migration.id} requires ${required}`);
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(migration.sql);
    db.prepare(`INSERT INTO schema_migrations (id, phase, applied_at_ms) VALUES (?, ?, ?)`).run(
      migration.id,
      migration.phase,
      atMs,
    );
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The transaction may already have been rolled back.
    }
    throw error;
  }
}

/** A code rollback records the deploy. It does not reverse a migration. */
export function codeRollback(db: DatabaseSync, deployId: string, atMs: number): RollbackRecord {
  if (deployId.trim() === "") throw new TypeError("deploy id is required");
  db.exec(LEDGER);
  db.prepare(`INSERT INTO deploy_rollbacks (deploy_id, at_ms) VALUES (?, ?)`).run(deployId, atMs);
  return { deployId, reversedMigrations: [] };
}

export function appliedMigrations(db: DatabaseSync): { id: string; phase: MigrationPhase }[] {
  db.exec(LEDGER);
  return db
    .prepare(`SELECT id, phase FROM schema_migrations ORDER BY applied_at_ms, id`)
    .all() as { id: string; phase: MigrationPhase }[];
}

function appliedIds(db: DatabaseSync): Set<string> {
  const rows = db.prepare(`SELECT id FROM schema_migrations`).all() as { id: string }[];
  return new Set(rows.map((row) => row.id));
}
