import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import {
  IDEMPOTENCY_RETENTION_MS,
  compensateAction,
  decideAction,
  dispatchAction,
  openOutbox,
  submitAction,
  type TicketAdapter,
} from "../src/action.ts";

const body = {
  scenarioId: "scenario-1",
  analysisState: "approved" as const,
  context: "Vendor approval waiting",
  evidenceLink: "/evidence/scenario-1",
};

test("a retry returns the same ticket, a rejection creates none, and compensation keeps that ticket", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0004-action.md"), "utf8");
  for (const phrase of [
    "The ticket adapter is a ServiceNow change request.",
    "No ServiceNow instance is connected.",
    "A retry does not create a second ticket.",
    "Analysis, ticket, attestation, and realization stay separate states.",
  ]) {
    assert.equal(adr.includes(phrase), true, phrase);
  }
  const db = openOutbox(join(mkdtempSync(join(tmpdir(), "cadence-outbox-")), "outbox.sqlite"));
  const nowMs = Date.parse("2026-10-17T00:00:00.000Z");
  assert.equal(submitAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", body, sourceQualityAccepted: false, nowMs }).ok, false);
  const submitted = submitAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", body, sourceQualityAccepted: true, nowMs });
  assert.equal(submitted.ok, true);
  if (!submitted.ok) return;
  assert.equal(submitted.record.ticketState, "submitted");
  assert.equal(submitted.record.analysisState, "approved");
  assert.equal(submitted.record.retainUntilMs, nowMs + IDEMPOTENCY_RETENTION_MS);
  assert.equal(JSON.stringify(submitted.record).includes("REQ"), false);
  const replay = submitAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", body, sourceQualityAccepted: true, nowMs });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.replayed, true);
  const conflict = submitAction(db, {
    tenantId: "tenant-a",
    idempotencyKey: "key-1",
    body: { ...body, context: "A different summary" },
    sourceQualityAccepted: true,
    nowMs,
  });
  assert.equal(conflict.ok, false);
  if (conflict.ok) return;
  assert.equal(conflict.reason, "conflict");
  assert.equal(decideAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", roles: ["analyst"], decision: "approved" }).ok, false);

  const rejected = submitAction(db, {
    tenantId: "tenant-a",
    idempotencyKey: "key-reject",
    body,
    sourceQualityAccepted: true,
    nowMs,
  });
  assert.equal(rejected.ok, true);
  assert.equal(
    decideAction(db, { tenantId: "tenant-a", idempotencyKey: "key-reject", roles: ["process_owner"], decision: "rejected" }).ok,
    true,
  );
  const rejectedAdapter = countingAdapter();
  const denied = dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "key-reject", adapter: rejectedAdapter.adapter });
  assert.equal(denied.ok, false);
  assert.equal(rejectedAdapter.creates, 0);

  assert.equal(
    decideAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", roles: ["process_owner"], decision: "approved" }).ok,
    true,
  );
  const adapter = countingAdapter();
  const first = dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", adapter: adapter.adapter });
  const second = dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", adapter: adapter.adapter });
  assert.equal(first.ok && second.ok, true);
  if (!first.ok || !second.ok) return;
  assert.equal(first.ticketId, second.ticketId);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(adapter.creates, 1);
  const compensated = compensateAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", reason: "delivery reversed", nowMs });
  assert.equal(compensated.ok, true);
  if (!compensated.ok) return;
  assert.equal(compensated.ticketId, first.ticketId);
  assert.equal(adapter.creates, 1);
  assert.equal(dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", adapter: adapter.adapter }).ok, false);
  db.close();
});

test("a failed delivery can be compensated without a second create", () => {
  const db = openOutbox(join(mkdtempSync(join(tmpdir(), "cadence-compensate-")), "outbox.sqlite"));
  const nowMs = Date.parse("2026-10-17T00:00:00.000Z");
  assert.equal(
    submitAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", body, sourceQualityAccepted: true, nowMs }).ok,
    true,
  );
  assert.equal(
    decideAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", roles: ["process_owner"], decision: "approved" }).ok,
    true,
  );
  let calls = 0;
  const failing: TicketAdapter = {
    create() {
      calls += 1;
      throw new Error("upstream unavailable");
    },
  };
  const failed = dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", adapter: failing });
  assert.equal(failed.ok, false);
  const compensated = compensateAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", reason: "upstream unavailable", nowMs });
  assert.equal(compensated.ok, true);
  if (!compensated.ok) return;
  assert.equal(compensated.ticketId, null);
  assert.equal(calls, 1);
  assert.equal(dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", adapter: failing }).ok, false);
  assert.equal(calls, 1);
  db.close();
});

function countingAdapter(): { adapter: TicketAdapter; creates: number } {
  const seen = new Map<string, string>();
  const state = { creates: 0 };
  return {
    get creates() {
      return state.creates;
    },
    adapter: {
      create(request) {
        const existing = seen.get(request.idempotencyKey);
        if (existing) return { ticketId: existing };
        state.creates += 1;
        const ticketId = `CHG${String(state.creates).padStart(4, "0")}`;
        seen.set(request.idempotencyKey, ticketId);
        return { ticketId };
      },
    },
  };
}
