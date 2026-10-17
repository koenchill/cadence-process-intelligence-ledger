import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  acknowledgeAction,
  completeAction,
  decideAction,
  dispatchAction,
  openOutbox,
  submitAction,
  type TicketAdapter,
} from "../src/index.ts";

const body = {
  scenarioId: "scenario-1",
  analysisState: "approved" as const,
  context: "Vendor approval waiting",
  evidenceLink: "/evidence/scenario-1",
};

test("acknowledgement and completion keep the same ticket and do not create another", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0014-lifecycle.md"), "utf8");
  assert.equal(adr.includes("A stored action begins at submitted."), true);
  assert.equal(adr.includes("Acknowledgement does not create a ticket."), true);
  assert.equal(adr.includes("Completion does not create a ticket."), true);
  assert.equal(adr.includes("No ServiceNow instance is connected."), true);
  const db = openOutbox(join(mkdtempSync(join(tmpdir(), "cadence-lifecycle-")), "outbox.sqlite"));
  const nowMs = Date.parse("2026-10-17T00:00:00.000Z");
  assert.equal(submitAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", body, sourceQualityAccepted: true, nowMs }).ok, true);
  assert.equal(completeAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1" }).ok, false);
  assert.equal(decideAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", roles: ["process_owner"], decision: "approved" }).ok, true);
  let creates = 0;
  const adapter: TicketAdapter = {
    create() {
      creates += 1;
      return { ticketId: "CHG0001" };
    },
  };
  const dispatched = dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", adapter });
  assert.equal(dispatched.ok, true);
  if (!dispatched.ok) return;
  assert.equal(completeAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1" }).ok, false);
  const acknowledged = acknowledgeAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1" });
  const acknowledgedAgain = acknowledgeAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1" });
  assert.equal(acknowledged.ok && acknowledgedAgain.ok, true);
  if (!acknowledged.ok || !acknowledgedAgain.ok) return;
  assert.equal(acknowledged.ticketId, dispatched.ticketId);
  assert.equal(acknowledgedAgain.ticketId, dispatched.ticketId);
  const completed = completeAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1" });
  const completedAgain = completeAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1" });
  assert.equal(completed.ok && completedAgain.ok, true);
  if (!completed.ok || !completedAgain.ok) return;
  assert.equal(completed.ticketId, dispatched.ticketId);
  assert.equal(acknowledgeAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1" }).ok, true);
  assert.equal(dispatchAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", adapter }).ok, true);
  assert.equal(creates, 1);
  const replay = submitAction(db, { tenantId: "tenant-a", idempotencyKey: "key-1", body, sourceQualityAccepted: true, nowMs });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.record.ticketState, "completed");
  db.close();
});
