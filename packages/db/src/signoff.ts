import type { DatabaseSync } from "node:sqlite";
import {
  assertErrorBand,
  confirmationShare,
  constraintCandidates,
  FINDINGS,
  type ErrorBand,
  type Finding,
} from "@cadence/domain";
import { CENSORING_POLICY } from "@cadence/evidence";
import { createStore } from "./store.ts";

export type BaselineSignoff = {
  ownerId: string;
  datasetId: string;
  engineVersion: string;
  censoringPolicy: string;
  calendarJson: string;
  signedAt: string;
};

export type CandidateFinding = {
  activity: string;
  finding: Finding;
  recordedAt: string;
};

export type SignoffResult = { ok: true; signoff: BaselineSignoff } | { ok: false; reason: "not_found" | "already_signed" };

export type FindingResult =
  | { ok: true; confirmationShare: number }
  | { ok: false; reason: "not_found" | "not_a_candidate" | "already_recorded" };

export type ExpectedRepeatResult = { ok: true } | { ok: false; reason: "not_found" | "unknown_activity" };

export function recordBaselineSignoff(
  db: DatabaseSync,
  tenantId: string,
  ownerId: string,
  datasetId: string,
  signedAt: string,
): SignoffResult {
  requireIdentity(tenantId, ownerId);
  const dataset = createStore(db).get(tenantId, ownerId, datasetId);
  if (!dataset) return { ok: false, reason: "not_found" };
  const calendarJson = JSON.stringify(dataset.calendar);
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = db
      .prepare(`SELECT 1 AS found FROM baseline_signoffs WHERE tenant_id = ? AND owner_id = ? AND dataset_id = ?`)
      .get(tenantId, ownerId, datasetId) as { found: number } | undefined;
    if (existing) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "already_signed" };
    }
    db.prepare(
      `INSERT INTO baseline_signoffs (
        tenant_id, owner_id, dataset_id, engine_version, censoring_policy, calendar_json, signed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(tenantId, ownerId, datasetId, dataset.engineVersion, CENSORING_POLICY, calendarJson, signedAt);
    db.prepare(`INSERT INTO audit (tenant_id, actor, action, reference, at) VALUES (?, ?, 'baseline.signoff', ?, ?)`).run(
      tenantId,
      ownerId,
      datasetId,
      signedAt,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return {
    ok: true,
    signoff: {
      ownerId,
      datasetId,
      engineVersion: dataset.engineVersion,
      censoringPolicy: CENSORING_POLICY,
      calendarJson,
      signedAt,
    },
  };
}

export function getBaselineSignoff(
  db: DatabaseSync,
  tenantId: string,
  ownerId: string,
  datasetId: string,
): BaselineSignoff | null {
  const row = db
    .prepare(
      `SELECT owner_id, dataset_id, engine_version, censoring_policy, calendar_json, signed_at
       FROM baseline_signoffs WHERE tenant_id = ? AND owner_id = ? AND dataset_id = ?`,
    )
    .get(tenantId, ownerId, datasetId) as
    | {
        owner_id: string;
        dataset_id: string;
        engine_version: string;
        censoring_policy: string;
        calendar_json: string;
        signed_at: string;
      }
    | undefined;
  if (!row) return null;
  return {
    ownerId: row.owner_id,
    datasetId: row.dataset_id,
    engineVersion: row.engine_version,
    censoringPolicy: row.censoring_policy,
    calendarJson: row.calendar_json,
    signedAt: row.signed_at,
  };
}

export function recordCandidateFinding(
  db: DatabaseSync,
  tenantId: string,
  ownerId: string,
  datasetId: string,
  activity: string,
  finding: Finding,
  recordedAt: string,
): FindingResult {
  requireIdentity(tenantId, ownerId);
  if (!FINDINGS.includes(finding)) throw new TypeError("finding is not one of the four owner results");
  const dataset = createStore(db).get(tenantId, ownerId, datasetId);
  if (!dataset) return { ok: false, reason: "not_found" };
  const candidates = constraintCandidates(dataset.events, dataset.calendar);
  if (!candidates.some((candidate) => candidate.activity === activity)) return { ok: false, reason: "not_a_candidate" };
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = db
      .prepare(
        `SELECT 1 AS found FROM candidate_findings WHERE tenant_id = ? AND owner_id = ? AND dataset_id = ? AND activity = ?`,
      )
      .get(tenantId, ownerId, datasetId, activity) as { found: number } | undefined;
    if (existing) {
      db.exec("ROLLBACK");
      return { ok: false, reason: "already_recorded" };
    }
    db.prepare(
      `INSERT INTO candidate_findings (tenant_id, owner_id, dataset_id, activity, finding, recorded_at) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(tenantId, ownerId, datasetId, activity, finding, recordedAt);
    db.prepare(`INSERT INTO audit (tenant_id, actor, action, reference, at) VALUES (?, ?, 'candidate.finding', ?, ?)`).run(
      tenantId,
      ownerId,
      `${datasetId}\u001f${activity}`,
      recordedAt,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const share = confirmationShare(candidates, listCandidateFindings(db, tenantId, ownerId, datasetId));
  if (share === null) throw new Error("confirmation share missing after a recorded finding");
  return { ok: true, confirmationShare: share };
}

export function listCandidateFindings(
  db: DatabaseSync,
  tenantId: string,
  ownerId: string,
  datasetId: string,
): CandidateFinding[] {
  const rows = db
    .prepare(
      `SELECT activity, finding, recorded_at FROM candidate_findings
       WHERE tenant_id = ? AND owner_id = ? AND dataset_id = ? ORDER BY activity`,
    )
    .all(tenantId, ownerId, datasetId) as { activity: string; finding: Finding; recorded_at: string }[];
  return rows.map((row) => ({ activity: row.activity, finding: row.finding, recordedAt: row.recorded_at }));
}

export function replaceExpectedRepeats(
  db: DatabaseSync,
  tenantId: string,
  ownerId: string,
  datasetId: string,
  activities: readonly string[],
  recordedAt: string,
): ExpectedRepeatResult {
  requireIdentity(tenantId, ownerId);
  const unique = new Set(activities);
  if (unique.size !== activities.length || activities.some((activity) => activity.trim() === "")) {
    throw new TypeError("expected repeats must be unique non-empty labels");
  }
  const dataset = createStore(db).get(tenantId, ownerId, datasetId);
  if (!dataset) return { ok: false, reason: "not_found" };
  const known = new Set(dataset.events.map((event) => event.activity));
  if (activities.some((activity) => !known.has(activity))) return { ok: false, reason: "unknown_activity" };
  const remove = db.prepare(`DELETE FROM expected_repeats WHERE tenant_id = ? AND owner_id = ? AND dataset_id = ?`);
  const insert = db.prepare(
    `INSERT INTO expected_repeats (tenant_id, owner_id, dataset_id, activity, recorded_at) VALUES (?, ?, ?, ?, ?)`,
  );
  db.exec("BEGIN IMMEDIATE");
  try {
    remove.run(tenantId, ownerId, datasetId);
    for (const activity of activities) insert.run(tenantId, ownerId, datasetId, activity, recordedAt);
    db.prepare(`INSERT INTO audit (tenant_id, actor, action, reference, at) VALUES (?, ?, 'expected_repeats.replace', ?, ?)`).run(
      tenantId,
      ownerId,
      datasetId,
      recordedAt,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { ok: true };
}

export function listExpectedRepeats(db: DatabaseSync, tenantId: string, ownerId: string, datasetId: string): string[] {
  const rows = db
    .prepare(
      `SELECT activity FROM expected_repeats WHERE tenant_id = ? AND owner_id = ? AND dataset_id = ? ORDER BY activity`,
    )
    .all(tenantId, ownerId, datasetId) as { activity: string }[];
  return rows.map((row) => row.activity);
}

export function agreeErrorBand(db: DatabaseSync, tenantId: string, ownerId: string, band: ErrorBand, agreedAt: string): void {
  requireIdentity(tenantId, ownerId);
  assertErrorBand(band);
  db.prepare(
    `INSERT INTO error_band_agreements (tenant_id, owner_id, median_ms, p95_ms, sla_fraction, agreed_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(tenantId, ownerId, band.medianMs, band.p95Ms, band.slaFraction, agreedAt);
  db.prepare(`INSERT INTO audit (tenant_id, actor, action, reference, at) VALUES (?, ?, 'error_band.agree', ?, ?)`).run(
    tenantId,
    ownerId,
    ownerId,
    agreedAt,
  );
}

export function latestErrorBand(
  db: DatabaseSync,
  tenantId: string,
  ownerId: string,
): (ErrorBand & { agreedAt: string }) | null {
  const row = db
    .prepare(
      `SELECT median_ms, p95_ms, sla_fraction, agreed_at FROM error_band_agreements
       WHERE tenant_id = ? AND owner_id = ? ORDER BY id DESC LIMIT 1`,
    )
    .get(tenantId, ownerId) as { median_ms: number; p95_ms: number; sla_fraction: number; agreed_at: string } | undefined;
  if (!row) return null;
  return { medianMs: row.median_ms, p95Ms: row.p95_ms, slaFraction: row.sla_fraction, agreedAt: row.agreed_at };
}

function requireIdentity(tenantId: string, ownerId: string): void {
  if (tenantId.trim() === "" || ownerId.trim() === "") throw new TypeError("tenant and owner are required");
}
