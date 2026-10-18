import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { CalendarPolicy, NormalizedEvent } from "@cadence/domain";
import { chunkEvents, datasetDigest, EventTooLargeError, readChunk } from "./chunks.ts";
import { markCommitmentsSourceDeleted } from "./commitments.ts";
import { LIMITS, type StoreLimits } from "./limits.ts";
import { ANALYSIS_EXPAND, REALIZATION_EXPAND, applyMigration } from "./migrate.ts";
import { SCHEMA_SQL } from "./schema.ts";

export type CreateDatasetInput = {
  tenantId: string;
  ownerId: string;
  actorId: string;
  name: string;
  source?: string;
  windowStart: string;
  windowEnd: string;
  calendar: CalendarPolicy;
  events: readonly NormalizedEvent[];
  uploadedBytes: number;
  engineVersion: string;
  createdAt: string;
};

export type StoredDataset = {
  id: string;
  tenantId: string;
  ownerId: string;
  name: string;
  source?: string;
  windowStart: string;
  windowEnd: string;
  calendar: CalendarPolicy;
  digest: string;
  engineVersion: string;
  createdAt: string;
  events: NormalizedEvent[];
};

export type Tombstone = {
  datasetId: string;
  tenantId: string;
  ownerId: string;
  digest: string;
  deletedAt: string;
  actor: string;
};

export type CreateDatasetResult =
  | { ok: true; dataset: StoredDataset }
  | {
      ok: false;
      reason: "quota_exceeded" | "too_many_events" | "too_many_activities" | "upload_too_large" | "event_too_large";
    };

export type DeleteDatasetResult = { ok: true; tombstone: Tombstone } | { ok: false; reason: "not_found" };

type DatasetRow = {
  id: string;
  tenant_id: string;
  owner_id: string;
  name: string;
  source: string | null;
  window_start: string;
  window_end: string;
  calendar_json: string;
  digest: string;
  engine_version: string;
  created_at: string;
};

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path, { timeout: 5_000 });
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");
  execWhenReady(db, "PRAGMA journal_mode = WAL");
  execWhenReady(db, SCHEMA_SQL);
  applyMigration(db, ANALYSIS_EXPAND, 0);
  applyMigration(db, REALIZATION_EXPAND, 0);
  return db;
}

function execWhenReady(db: DatabaseSync, sql: string): void {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      db.exec(sql);
      return;
    } catch (error) {
      const code = typeof error === "object" && error !== null && "errcode" in error ? Number(error.errcode) : 0;
      const busy = code === 5 || code === 261;
      if (!busy || attempt === 19) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

export function createStore(db: DatabaseSync, limits: StoreLimits = LIMITS) {
  const reserveQuota = db.prepare(`
    INSERT INTO quota_counters (tenant_id, owner_id, resource_type, count)
    VALUES (?, ?, 'dataset', 1)
    ON CONFLICT (tenant_id, owner_id, resource_type)
    DO UPDATE SET count = count + 1
    WHERE quota_counters.count < ?
  `);
  const releaseQuota = db.prepare(`
    UPDATE quota_counters
    SET count = count - 1
    WHERE tenant_id = ? AND owner_id = ? AND resource_type = 'dataset' AND count > 0
  `);
  const insertDataset = db.prepare(`
    INSERT INTO datasets (
      id, tenant_id, owner_id, name, source, window_start, window_end, calendar_json, digest, engine_version, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertChunk = db.prepare(`
    INSERT INTO event_chunks (tenant_id, dataset_id, sequence, events_json) VALUES (?, ?, ?, ?)
  `);
  const insertAudit = db.prepare(`
    INSERT INTO audit (tenant_id, actor, action, reference, at) VALUES (?, ?, ?, ?, ?)
  `);
  const selectOwned = db.prepare(`
    SELECT id, tenant_id, owner_id, name, source, window_start, window_end, calendar_json, digest, engine_version, created_at
    FROM datasets
    WHERE id = ? AND tenant_id = ? AND owner_id = ?
  `);
  const selectChunks = db.prepare(`
    SELECT events_json FROM event_chunks WHERE dataset_id = ? ORDER BY sequence
  `);
  const deleteChunks = db.prepare(`DELETE FROM event_chunks WHERE dataset_id = ? AND tenant_id = ?`);
  const deleteDataset = db.prepare(`DELETE FROM datasets WHERE id = ? AND tenant_id = ? AND owner_id = ?`);
  const insertTombstone = db.prepare(`
    INSERT INTO tombstones (dataset_id, tenant_id, owner_id, digest, deleted_at, actor) VALUES (?, ?, ?, ?, ?, ?)
  `);

  return {
    create(input: CreateDatasetInput): CreateDatasetResult {
      requireIdentity(input.tenantId, input.ownerId, input.name);
      const rejection = rejectOversized(input, limits);
      if (rejection) return rejection;
      let chunks: string[];
      try {
        chunks = chunkEvents(input.events, limits.maxChunkBytes);
      } catch (error) {
        if (error instanceof EventTooLargeError) return { ok: false, reason: "event_too_large" };
        throw error;
      }

      const id = randomUUID();
      const digest = datasetDigest(input.events);
      db.exec("BEGIN IMMEDIATE");
      try {
        const reserved = reserveQuota.run(input.tenantId, input.ownerId, limits.maxDatasetsPerOwner);
        if (reserved.changes !== 1) {
          db.exec("ROLLBACK");
          return { ok: false, reason: "quota_exceeded" };
        }
        insertDataset.run(
          id,
          input.tenantId,
          input.ownerId,
          input.name,
          input.source ?? null,
          input.windowStart,
          input.windowEnd,
          JSON.stringify(input.calendar),
          digest,
          input.engineVersion,
          input.createdAt,
        );
        chunks.forEach((eventsJson, sequence) => insertChunk.run(input.tenantId, id, sequence, eventsJson));
        insertAudit.run(input.tenantId, input.actorId, "dataset.create", id, input.createdAt);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      const dataset = this.get(input.tenantId, input.ownerId, id);
      if (!dataset) throw new Error("dataset missing after insert");
      return { ok: true, dataset };
    },

    get(tenantId: string, ownerId: string, datasetId: string): StoredDataset | null {
      const row = selectOwned.get(datasetId, tenantId, ownerId) as DatasetRow | undefined;
      if (!row) return null;
      const events = (selectChunks.all(datasetId) as { events_json: string }[]).flatMap((chunk) =>
        readChunk(chunk.events_json),
      );
      return toDataset(row, events);
    },

    delete(tenantId: string, ownerId: string, datasetId: string, actorId: string, deletedAt: string): DeleteDatasetResult {
      db.exec("BEGIN IMMEDIATE");
      try {
        const row = selectOwned.get(datasetId, tenantId, ownerId) as DatasetRow | undefined;
        if (!row) {
          db.exec("ROLLBACK");
          return { ok: false, reason: "not_found" };
        }
        const tombstone: Tombstone = {
          datasetId: row.id,
          tenantId: row.tenant_id,
          ownerId: row.owner_id,
          digest: row.digest,
          deletedAt,
          actor: actorId,
        };
        insertTombstone.run(
          tombstone.datasetId,
          tombstone.tenantId,
          tombstone.ownerId,
          tombstone.digest,
          tombstone.deletedAt,
          tombstone.actor,
        );
        markCommitmentsSourceDeleted(db, tenantId, ownerId, datasetId);
        deleteChunks.run(datasetId, tenantId);
        deleteDataset.run(datasetId, tenantId, ownerId);
        releaseQuota.run(tenantId, ownerId);
        insertAudit.run(tenantId, actorId, "dataset.delete", datasetId, deletedAt);
        db.exec("COMMIT");
        return { ok: true, tombstone };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },

    chunkCount(datasetId: string): number {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM event_chunks WHERE dataset_id = ?`).get(datasetId) as { n: number };
      return row.n;
    },
  };
}

function rejectOversized(
  input: CreateDatasetInput,
  limits: StoreLimits,
): Extract<CreateDatasetResult, { ok: false }> | null {
  if (input.uploadedBytes > limits.maxUploadBytes) return { ok: false, reason: "upload_too_large" };
  if (input.events.length > limits.maxEvents) return { ok: false, reason: "too_many_events" };
  const activities = new Set(input.events.map((event) => event.activity));
  if (activities.size > limits.maxActivities) return { ok: false, reason: "too_many_activities" };
  return null;
}

function requireIdentity(tenantId: string, ownerId: string, name: string): void {
  if (tenantId.trim() === "" || ownerId.trim() === "" || name.trim() === "") {
    throw new TypeError("tenant, owner, and name are required");
  }
}

function toDataset(row: DatasetRow, events: NormalizedEvent[]): StoredDataset {
  const dataset: StoredDataset = {
    id: row.id,
    tenantId: row.tenant_id,
    ownerId: row.owner_id,
    name: row.name,
    windowStart: row.window_start,
    windowEnd: row.window_end,
    calendar: JSON.parse(row.calendar_json) as CalendarPolicy,
    digest: row.digest,
    engineVersion: row.engine_version,
    createdAt: row.created_at,
    events,
  };
  if (row.source !== null) dataset.source = row.source;
  return dataset;
}
