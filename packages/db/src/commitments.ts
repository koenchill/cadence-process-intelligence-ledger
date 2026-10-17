import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CalendarPolicy } from "@cadence/domain";
import {
  buildEvidence,
  commitmentAad,
  decryptSalt,
  digestCanonical,
  encryptSalt,
  type EvidenceCase,
  type ReviewState,
} from "@cadence/evidence";

export type CreateCommitmentInput = {
  tenantId: string;
  ownerId: string;
  actorId: string;
  scenarioId: string;
  datasetId: string;
  scenario: {
    activity: string;
    adoption: number;
    waitingReduction: number;
    executionReduction: number;
    seed: string;
    hash: string;
  };
  cases: readonly EvidenceCase[];
  review: {
    state: ReviewState;
    selfReview: boolean;
  };
  key: Buffer;
  createdAt: string;
  saltHex?: string;
};

export type StoredCommitment = {
  id: string;
  scenarioId: string;
  datasetId: string;
  canonical: string;
  digest: string;
  saltHex: string;
  createdAt: string;
  sourceDeleted: boolean;
};

export type CreateCommitmentResult =
  | { ok: true; commitment: StoredCommitment }
  | { ok: false; reason: "dataset_not_found" | "already_committed" };

type DatasetIdentity = { digest: string; engine_version: string; calendar_json: string };

type CommitmentRow = {
  id: string;
  scenario_id: string;
  dataset_id: string;
  canonical_json: string;
  digest: string;
  salt_iv: string;
  salt_ciphertext: string;
  created_at: string;
  source_deleted: number;
};

export function createCommitment(db: DatabaseSync, input: CreateCommitmentInput): CreateCommitmentResult {
  if (input.key.length !== 32) throw new TypeError("application key must be 32 bytes");
  db.exec("BEGIN IMMEDIATE");
  try {
    const dataset = db
      .prepare(`SELECT digest, engine_version, calendar_json FROM datasets WHERE id = ? AND tenant_id = ? AND owner_id = ?`)
      .get(input.datasetId, input.tenantId, input.ownerId) as DatasetIdentity | undefined;
    if (!dataset) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "dataset_not_found" };
    }
    const existing = db
      .prepare(`SELECT id FROM commitments WHERE tenant_id = ? AND owner_id = ? AND scenario_id = ?`)
      .get(input.tenantId, input.ownerId, input.scenarioId);
    if (existing) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "already_committed" };
    }
    const evidence = buildEvidence({
      engineVersion: dataset.engine_version,
      datasetDigest: dataset.digest,
      calendar: JSON.parse(dataset.calendar_json) as CalendarPolicy,
      scenario: input.scenario,
      cases: input.cases,
      review: input.review,
      createdAt: input.createdAt,
      ...(input.saltHex ? { saltHex: input.saltHex } : {}),
    });
    const encrypted = encryptSalt(Buffer.from(evidence.saltHex, "hex"), input.key, commitmentAad(input.ownerId, input.scenarioId));
    const id = randomUUID();
    db.prepare(
      `INSERT INTO commitments (
        id, tenant_id, owner_id, scenario_id, dataset_id, canonical_json, digest, salt_iv, salt_ciphertext, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.tenantId,
      input.ownerId,
      input.scenarioId,
      input.datasetId,
      evidence.canonical,
      evidence.digest,
      encrypted.ivHex,
      encrypted.ciphertextHex,
      input.createdAt,
    );
    db.prepare(`INSERT INTO audit (tenant_id, actor, action, reference, at) VALUES (?, ?, 'commitment.create', ?, ?)`).run(
      input.tenantId,
      input.actorId,
      id,
      input.createdAt,
    );
    db.exec("COMMIT");
    const stored = getCommitment(db, input.tenantId, input.ownerId, input.scenarioId, input.key);
    if (!stored) throw new Error("commitment missing after insert");
    if (digestCanonical(stored.canonical) !== stored.digest) throw new Error("stored digest does not match canonical bytes");
    return { ok: true, commitment: stored };
  } catch (error) {
    rollbackQuietly(db);
    if (isUniqueConstraint(error)) return { ok: false, reason: "already_committed" };
    throw error;
  }
}

export function getCommitment(
  db: DatabaseSync,
  tenantId: string,
  ownerId: string,
  scenarioId: string,
  key: Buffer,
): StoredCommitment | null {
  const row = db
    .prepare(
      `SELECT id, scenario_id, dataset_id, canonical_json, digest, salt_iv, salt_ciphertext, created_at, source_deleted
       FROM commitments WHERE tenant_id = ? AND owner_id = ? AND scenario_id = ?`,
    )
    .get(tenantId, ownerId, scenarioId) as CommitmentRow | undefined;
  if (!row) return null;
  const salt = decryptSalt(
    { algorithm: "aes-256-gcm", ivHex: row.salt_iv, ciphertextHex: row.salt_ciphertext },
    key,
    commitmentAad(ownerId, scenarioId),
  );
  return {
    id: row.id,
    scenarioId: row.scenario_id,
    datasetId: row.dataset_id,
    canonical: row.canonical_json,
    digest: row.digest,
    saltHex: salt.toString("hex"),
    createdAt: row.created_at,
    sourceDeleted: row.source_deleted === 1,
  };
}

export function markCommitmentsSourceDeleted(db: DatabaseSync, tenantId: string, ownerId: string, datasetId: string): void {
  db.prepare(`UPDATE commitments SET source_deleted = 1 WHERE tenant_id = ? AND owner_id = ? AND dataset_id = ?`).run(
    tenantId,
    ownerId,
    datasetId,
  );
}

function rollbackQuietly(db: DatabaseSync): void {
  try {
    db.exec("ROLLBACK");
  } catch {
    // The transaction may already have been rolled back.
  }
}

function isUniqueConstraint(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("errcode" in error)) return false;
  return (Number(error.errcode) & 0xff) === 19;
}
