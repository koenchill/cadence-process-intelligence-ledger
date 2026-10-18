import { DatabaseSync } from "node:sqlite";
import { LEASE_MS } from "./hosting.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'leased', 'succeeded', 'dead')),
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL CHECK (max_attempts >= 1),
  fence INTEGER NOT NULL CHECK (fence >= 0),
  worker_id TEXT,
  lease_until_ms INTEGER,
  available_at_ms INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dead_letters (
  job_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  reason TEXT NOT NULL,
  dead_at_ms INTEGER NOT NULL
);
`;

export type ClaimedJob = {
  id: string;
  tenantId: string;
  kind: string;
  payload: unknown;
  fence: number;
  attempts: number;
};

export type LeaseRefusal = { ok: false; reason: "fenced" | "finished" };

type JobRow = {
  id: string;
  tenant_id: string;
  kind: string;
  payload_json: string;
  state: string;
  attempts: number;
  max_attempts: number;
  fence: number;
  worker_id: string | null;
};

export function openJobs(path: string): DatabaseSync {
  const db = new DatabaseSync(path, { timeout: 5_000 });
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec(SCHEMA);
  return db;
}

export function enqueue(
  db: DatabaseSync,
  input: {
    id: string;
    tenantId: string;
    kind: string;
    payload: unknown;
    nowMs: number;
    maxAttempts?: number;
  },
): void {
  requireText(input.id, "job id");
  requireText(input.tenantId, "tenant");
  requireText(input.kind, "kind");
  const maxAttempts = input.maxAttempts ?? 3;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new TypeError("max attempts must be a positive integer");
  db.prepare(
    `INSERT INTO jobs (
      id, tenant_id, kind, payload_json, state, attempts, max_attempts, fence, available_at_ms, created_at_ms
    ) VALUES (?, ?, ?, ?, 'queued', 0, ?, 0, ?, ?)`,
  ).run(input.id, input.tenantId, input.kind, JSON.stringify(input.payload), maxAttempts, input.nowMs, input.nowMs);
}

/** The tenant is the one stored on the job. A payload field cannot replace it. */
export function tenantFromJob(job: { tenantId: string }): string {
  return job.tenantId;
}

export function claim(db: DatabaseSync, workerId: string, nowMs: number, leaseMs = LEASE_MS): ClaimedJob | null {
  requireText(workerId, "worker");
  if (!Number.isInteger(leaseMs) || leaseMs < 1) throw new TypeError("lease must be a positive integer");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (;;) {
      const row = db
        .prepare(
          `SELECT id, tenant_id, kind, payload_json, state, attempts, max_attempts, fence, worker_id
           FROM jobs
           WHERE (state = 'queued' AND available_at_ms <= ? OR state = 'leased' AND lease_until_ms <= ?)
             AND tenant_id NOT IN (
               SELECT tenant_id FROM jobs WHERE state = 'leased' AND lease_until_ms > ?
             )
           ORDER BY created_at_ms ASC, id ASC
           LIMIT 1`,
        )
        .get(nowMs, nowMs, nowMs) as JobRow | undefined;
      if (!row) {
        db.exec("COMMIT");
        return null;
      }
      if (row.attempts >= row.max_attempts) {
        moveToDead(db, row, "attempts_exhausted", nowMs);
        continue;
      }
      const fence = row.fence + 1;
      const updated = db
        .prepare(
          `UPDATE jobs
           SET state = 'leased', fence = ?, attempts = ?, worker_id = ?, lease_until_ms = ?
           WHERE id = ? AND fence = ? AND state = ?`,
        )
        .run(fence, row.attempts + 1, workerId, nowMs + leaseMs, row.id, row.fence, row.state);
      if (updated.changes !== 1) continue;
      db.exec("COMMIT");
      return {
        id: row.id,
        tenantId: row.tenant_id,
        kind: row.kind,
        payload: JSON.parse(row.payload_json) as unknown,
        fence,
        attempts: row.attempts + 1,
      };
    }
  } catch (error) {
    rollbackQuietly(db);
    throw error;
  }
}

export function heartbeat(
  db: DatabaseSync,
  jobId: string,
  fence: number,
  workerId: string,
  nowMs: number,
  leaseMs = LEASE_MS,
): { ok: true; leaseUntilMs: number } | LeaseRefusal {
  const leaseUntilMs = nowMs + leaseMs;
  const updated = db
    .prepare(
      `UPDATE jobs SET lease_until_ms = ?
       WHERE id = ? AND fence = ? AND worker_id = ? AND state = 'leased'`,
    )
    .run(leaseUntilMs, jobId, fence, workerId);
  if (updated.changes === 1) return { ok: true, leaseUntilMs };
  return refusal(db, jobId);
}

export function complete(db: DatabaseSync, jobId: string, fence: number, workerId: string): { ok: true } | LeaseRefusal {
  const updated = db
    .prepare(
      `UPDATE jobs SET state = 'succeeded', worker_id = NULL, lease_until_ms = NULL
       WHERE id = ? AND fence = ? AND worker_id = ? AND state = 'leased'`,
    )
    .run(jobId, fence, workerId);
  if (updated.changes === 1) return { ok: true };
  return refusal(db, jobId);
}

export function fail(
  db: DatabaseSync,
  jobId: string,
  fence: number,
  workerId: string,
  nowMs: number,
  reason: string,
  delayMs = 0,
): { ok: true; state: "queued" | "dead" } | LeaseRefusal {
  requireText(reason, "reason");
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = load(db, jobId);
    if (!row || row.state === "succeeded" || row.state === "dead") {
      db.exec("COMMIT");
      return { ok: false, reason: "finished" };
    }
    if (row.state !== "leased" || row.fence !== fence || row.worker_id !== workerId) {
      db.exec("COMMIT");
      return { ok: false, reason: "fenced" };
    }
    if (row.attempts >= row.max_attempts) {
      moveToDead(db, row, reason, nowMs);
      db.exec("COMMIT");
      return { ok: true, state: "dead" };
    }
    db.prepare(
      `UPDATE jobs
       SET state = 'queued', worker_id = NULL, lease_until_ms = NULL, available_at_ms = ?
       WHERE id = ? AND fence = ?`,
    ).run(nowMs + delayMs, jobId, fence);
    db.exec("COMMIT");
    return { ok: true, state: "queued" };
  } catch (error) {
    rollbackQuietly(db);
    throw error;
  }
}

export function deadLetter(db: DatabaseSync, jobId: string): { reason: string; attempts: number } | null {
  const row = db
    .prepare(`SELECT reason, attempts FROM dead_letters WHERE job_id = ?`)
    .get(jobId) as { reason: string; attempts: number } | undefined;
  return row ?? null;
}

function moveToDead(db: DatabaseSync, row: JobRow, reason: string, nowMs: number): void {
  db.prepare(
    `INSERT INTO dead_letters (job_id, tenant_id, kind, payload_json, attempts, reason, dead_at_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(row.id, row.tenant_id, row.kind, row.payload_json, row.attempts, reason, nowMs);
  db.prepare(`UPDATE jobs SET state = 'dead', worker_id = NULL, lease_until_ms = NULL WHERE id = ?`).run(row.id);
}

function refusal(db: DatabaseSync, jobId: string): LeaseRefusal {
  const row = load(db, jobId);
  if (!row || row.state === "succeeded" || row.state === "dead") return { ok: false, reason: "finished" };
  return { ok: false, reason: "fenced" };
}

function load(db: DatabaseSync, jobId: string): JobRow | undefined {
  return db
    .prepare(
      `SELECT id, tenant_id, kind, payload_json, state, attempts, max_attempts, fence, worker_id FROM jobs WHERE id = ?`,
    )
    .get(jobId) as JobRow | undefined;
}

function requireText(value: string, label: string): void {
  if (value.trim() === "") throw new TypeError(`${label} is required`);
}

function rollbackQuietly(db: DatabaseSync): void {
  try {
    db.exec("ROLLBACK");
  } catch {
    // The transaction may already have been rolled back.
  }
}
