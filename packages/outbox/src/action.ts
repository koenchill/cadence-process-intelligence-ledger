import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { allows, type Role } from "@cadence/auth";

/** ServiceNow change requests only. Jira is not added. No instance is addressed here. */
export const TICKET_OPERATION = "servicenow.change_request";

export const IDEMPOTENCY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const MAX_CONTEXT = 500;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS actions (
  tenant_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  analysis_state TEXT NOT NULL CHECK (analysis_state IN ('approved', 'rejected')),
  context TEXT NOT NULL,
  evidence_link TEXT NOT NULL,
  ticket_state TEXT NOT NULL CHECK (ticket_state IN (
    'submitted', 'approved', 'rejected', 'dispatched', 'acknowledged', 'completed', 'failed', 'compensated'
  )),
  ticket_id TEXT,
  retain_until_ms INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, operation, idempotency_key)
);

CREATE TABLE IF NOT EXISTS compensations (
  tenant_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  ticket_id TEXT,
  reason TEXT NOT NULL,
  recorded_at_ms INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, operation, idempotency_key)
);
`;

export type ChangeRequest = {
  idempotencyKey: string;
  scenarioId: string;
  context: string;
  evidenceLink: string;
};

export type TicketAdapter = {
  create(request: ChangeRequest): { ticketId: string };
};

export type ActionBody = {
  scenarioId: string;
  analysisState: "approved" | "rejected";
  context: string;
  evidenceLink: string;
};

export type ActionRecord = {
  scenarioId: string;
  analysisState: "approved" | "rejected";
  ticketState: string;
  ticketId: string | null;
  context: string;
  evidenceLink: string;
  retainUntilMs: number;
};

type ActionRow = {
  request_digest: string;
  scenario_id: string;
  analysis_state: "approved" | "rejected";
  context: string;
  evidence_link: string;
  ticket_state: string;
  ticket_id: string | null;
  retain_until_ms: number;
};

export function openOutbox(path: string): DatabaseSync {
  const db = new DatabaseSync(path, { timeout: 5_000 });
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec(SCHEMA);
  return db;
}

export function requestDigest(body: ActionBody): string {
  return createHash("sha256")
    .update([body.scenarioId, body.analysisState, body.context, body.evidenceLink].join("\u001f"))
    .digest("hex");
}

export function submitAction(
  db: DatabaseSync,
  input: {
    tenantId: string;
    idempotencyKey: string;
    body: ActionBody;
    sourceQualityAccepted: boolean;
    nowMs: number;
  },
): { ok: true; record: ActionRecord; replayed: boolean } | { ok: false; reason: "source_quality" | "analysis_rejected" | "conflict" | "invalid" } {
  const invalid = validateBody(input.body, input.tenantId, input.idempotencyKey);
  if (invalid) return { ok: false, reason: "invalid" };
  if (!input.sourceQualityAccepted) return { ok: false, reason: "source_quality" };
  if (input.body.analysisState !== "approved") return { ok: false, reason: "analysis_rejected" };
  const digest = requestDigest(input.body);
  const existing = load(db, input.tenantId, input.idempotencyKey);
  if (existing) {
    if (existing.request_digest !== digest) return { ok: false, reason: "conflict" };
    return { ok: true, record: toRecord(existing), replayed: true };
  }
  db.prepare(
    `INSERT INTO actions (
      tenant_id, operation, idempotency_key, request_digest, scenario_id, analysis_state, context, evidence_link,
      ticket_state, retain_until_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?)`,
  ).run(
    input.tenantId,
    TICKET_OPERATION,
    input.idempotencyKey,
    digest,
    input.body.scenarioId,
    input.body.analysisState,
    input.body.context,
    input.body.evidenceLink,
    input.nowMs + IDEMPOTENCY_RETENTION_MS,
  );
  const stored = load(db, input.tenantId, input.idempotencyKey);
  if (!stored) throw new Error("action missing after insert");
  return { ok: true, record: toRecord(stored), replayed: false };
}

export function decideAction(
  db: DatabaseSync,
  input: { tenantId: string; idempotencyKey: string; roles: readonly Role[]; decision: "approved" | "rejected" },
): { ok: true; record: ActionRecord } | { ok: false; reason: "missing_role" | "not_found" | "conflict" } {
  if (!allows(input.roles, "authorize_action")) return { ok: false, reason: "missing_role" };
  const existing = load(db, input.tenantId, input.idempotencyKey);
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.ticket_state !== "submitted") return { ok: false, reason: "conflict" };
  db.prepare(
    `UPDATE actions SET ticket_state = ? WHERE tenant_id = ? AND operation = ? AND idempotency_key = ? AND ticket_state = 'submitted'`,
  ).run(input.decision, input.tenantId, TICKET_OPERATION, input.idempotencyKey);
  const stored = load(db, input.tenantId, input.idempotencyKey);
  if (!stored) throw new Error("action missing after decision");
  return { ok: true, record: toRecord(stored) };
}

export function dispatchAction(
  db: DatabaseSync,
  input: { tenantId: string; idempotencyKey: string; adapter: TicketAdapter },
): { ok: true; ticketId: string; created: boolean } | { ok: false; reason: "not_found" | "rejected" | "failed" | "compensated" } {
  const existing = load(db, input.tenantId, input.idempotencyKey);
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.ticket_state === "rejected") return { ok: false, reason: "rejected" };
  if (existing.ticket_state === "compensated") return { ok: false, reason: "compensated" };
  if (existing.ticket_id) return { ok: true, ticketId: existing.ticket_id, created: false };
  if (existing.ticket_state !== "approved" && existing.ticket_state !== "failed") return { ok: false, reason: "failed" };
  let ticketId: string;
  try {
    ticketId = input.adapter.create({
      idempotencyKey: input.idempotencyKey,
      scenarioId: existing.scenario_id,
      context: existing.context,
      evidenceLink: existing.evidence_link,
    }).ticketId;
  } catch {
    db.prepare(
      `UPDATE actions SET ticket_state = 'failed' WHERE tenant_id = ? AND operation = ? AND idempotency_key = ? AND ticket_id IS NULL`,
    ).run(input.tenantId, TICKET_OPERATION, input.idempotencyKey);
    return { ok: false, reason: "failed" };
  }
  if (ticketId.trim() === "") return { ok: false, reason: "failed" };
  db.prepare(
    `UPDATE actions SET ticket_state = 'dispatched', ticket_id = ?
     WHERE tenant_id = ? AND operation = ? AND idempotency_key = ? AND ticket_id IS NULL`,
  ).run(ticketId, input.tenantId, TICKET_OPERATION, input.idempotencyKey);
  return { ok: true, ticketId, created: true };
}

export function compensateAction(
  db: DatabaseSync,
  input: { tenantId: string; idempotencyKey: string; reason: string; nowMs: number },
): { ok: true; ticketId: string | null } | { ok: false; reason: "not_found" | "not_compensatable" } {
  if (input.reason.trim() === "") throw new TypeError("compensation reason is required");
  const existing = load(db, input.tenantId, input.idempotencyKey);
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.ticket_state !== "dispatched" && existing.ticket_state !== "failed") {
    return { ok: false, reason: "not_compensatable" };
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      `UPDATE actions SET ticket_state = 'compensated' WHERE tenant_id = ? AND operation = ? AND idempotency_key = ?`,
    ).run(input.tenantId, TICKET_OPERATION, input.idempotencyKey);
    db.prepare(
      `INSERT INTO compensations (tenant_id, operation, idempotency_key, ticket_id, reason, recorded_at_ms)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(input.tenantId, TICKET_OPERATION, input.idempotencyKey, existing.ticket_id, input.reason, input.nowMs);
    db.exec("COMMIT");
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The transaction may already have been rolled back.
    }
    throw error;
  }
  return { ok: true, ticketId: existing.ticket_id };
}

/** The caller reports that the external system accepted the ticket. This does not create one. */
export function acknowledgeAction(
  db: DatabaseSync,
  input: { tenantId: string; idempotencyKey: string },
): { ok: true; ticketId: string } | { ok: false; reason: "not_found" | "not_dispatched" } {
  const existing = load(db, input.tenantId, input.idempotencyKey);
  if (!existing) return { ok: false, reason: "not_found" };
  if ((existing.ticket_state === "acknowledged" || existing.ticket_state === "completed") && existing.ticket_id) {
    return { ok: true, ticketId: existing.ticket_id };
  }
  if (existing.ticket_state !== "dispatched" || !existing.ticket_id) return { ok: false, reason: "not_dispatched" };
  db.prepare(
    `UPDATE actions SET ticket_state = 'acknowledged'
     WHERE tenant_id = ? AND operation = ? AND idempotency_key = ? AND ticket_state = 'dispatched'`,
  ).run(input.tenantId, TICKET_OPERATION, input.idempotencyKey);
  return { ok: true, ticketId: existing.ticket_id };
}

/** Completion follows acknowledgement. This does not create a ticket. */
export function completeAction(
  db: DatabaseSync,
  input: { tenantId: string; idempotencyKey: string },
): { ok: true; ticketId: string } | { ok: false; reason: "not_found" | "not_acknowledged" } {
  const existing = load(db, input.tenantId, input.idempotencyKey);
  if (!existing) return { ok: false, reason: "not_found" };
  if (existing.ticket_state === "completed" && existing.ticket_id) return { ok: true, ticketId: existing.ticket_id };
  if (existing.ticket_state !== "acknowledged" || !existing.ticket_id) return { ok: false, reason: "not_acknowledged" };
  db.prepare(
    `UPDATE actions SET ticket_state = 'completed'
     WHERE tenant_id = ? AND operation = ? AND idempotency_key = ? AND ticket_state = 'acknowledged'`,
  ).run(input.tenantId, TICKET_OPERATION, input.idempotencyKey);
  return { ok: true, ticketId: existing.ticket_id };
}

function validateBody(body: ActionBody, tenantId: string, idempotencyKey: string): boolean {
  if (tenantId.trim() === "" || idempotencyKey.trim() === "" || body.scenarioId.trim() === "") return true;
  if (body.context.trim() === "" || body.context.length > MAX_CONTEXT) return true;
  if (!/^\/evidence\/[A-Za-z0-9-]+$/.test(body.evidenceLink)) return true;
  return false;
}

function load(db: DatabaseSync, tenantId: string, idempotencyKey: string): ActionRow | undefined {
  return db
    .prepare(
      `SELECT request_digest, scenario_id, analysis_state, context, evidence_link, ticket_state, ticket_id, retain_until_ms
       FROM actions WHERE tenant_id = ? AND operation = ? AND idempotency_key = ?`,
    )
    .get(tenantId, TICKET_OPERATION, idempotencyKey) as ActionRow | undefined;
}

function toRecord(row: ActionRow): ActionRecord {
  return {
    scenarioId: row.scenario_id,
    analysisState: row.analysis_state,
    ticketState: row.ticket_state,
    ticketId: row.ticket_id,
    context: row.context,
    evidenceLink: row.evidence_link,
    retainUntilMs: row.retain_until_ms,
  };
}
