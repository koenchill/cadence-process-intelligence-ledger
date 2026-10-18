import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ALERTS,
  ASSURANCE,
  PEN_TEST_SCOPE,
  PLANNING_WORKLOAD,
  PROPOSED_SLOS,
  QUESTIONNAIRE,
  SOC2_CONTROLS,
  SOC2_OBSERVATION,
  alertDrill,
  auditRecord,
  matchesPlanningWorkload,
  mayDelete,
  measureSeparately,
  overBudget,
  platformCost,
  tenantCost,
} from "../src/index.ts";

test("queue time and compute time are measured apart, and the planning workload was not run", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0006-launch.md"), "utf8");
  for (const phrase of [
    "The planning workload was not executed.",
    "A matching count does not mark the planning workload executed.",
    "No penetration test has been performed.",
    "The penetration test scope is named.",
    "No penetration test report is stored.",
    "No SOC 2 Type I report has been issued.",
    "The SOC 2 control set is named in code.",
    "No observation period has started.",
    "Cost figures are estimates, not an invoice.",
  ]) {
    assert.equal(adr.includes(phrase), true, phrase);
  }
  assert.equal(PLANNING_WORKLOAD.eventsPerDataset, 1_000_000);
  assert.equal(PLANNING_WORKLOAD.concurrentAnalyses, 10);
  assert.equal(PLANNING_WORKLOAD.simultaneousUsers, 50);
  assert.equal(PLANNING_WORKLOAD.executed, false);
  assert.equal(PROPOSED_SLOS.observed, false);
  const shaped = matchesPlanningWorkload({
    eventsPerDataset: 1_000_000,
    concurrentAnalyses: 10,
    simultaneousUsers: 50,
    queueMs: 1,
    computeMs: 2,
  });
  assert.equal(shaped.matches, true);
  assert.equal(shaped.executed, false);
  assert.equal(PLANNING_WORKLOAD.executed, false);
  assert.equal(
    matchesPlanningWorkload({
      eventsPerDataset: 1,
      concurrentAnalyses: 10,
      simultaneousUsers: 50,
      queueMs: 1,
      computeMs: 2,
    }).matches,
    false,
  );
  const order: string[] = [];
  const measured = measureSeparately({
    queue() {
      order.push("queue");
    },
    compute() {
      order.push("compute");
    },
  });
  assert.deepEqual(order, ["queue", "compute"]);
  assert.equal(Number.isFinite(measured.queueMs) && measured.queueMs >= 0, true);
  assert.equal(Number.isFinite(measured.computeMs) && measured.computeMs >= 0, true);
});

test("a tenant over budget alerts, and a legal hold blocks deletion", () => {
  const cost = tenantCost({ storedEvents: 100, cpuSeconds: 2, connectorCalls: 3, attestations: 1 });
  assert.equal(cost, 235);
  assert.equal(overBudget(cost, 235), false);
  assert.equal(overBudget(cost, 200), true);
  assert.equal(platformCost([cost, 10]), 245);
  assert.equal(overBudget(platformCost([cost, 10]), 240), true);
  assert.throws(() => tenantCost({ storedEvents: 1.5, cpuSeconds: 0, connectorCalls: 0, attestations: 0 }));
  assert.deepEqual(mayDelete({ legalHold: true }), { ok: false, reason: "legal_hold" });
  assert.deepEqual(mayDelete({ legalHold: false }), { ok: true });
});

test("the audit line drops event content and an alert does not block a finished analysis", () => {
  const record = auditRecord({
    actor: "analyst-1",
    tenantId: "tenant-a",
    action: "dataset.delete",
    object: "dataset-1",
    result: "denied",
    at: "2026-10-17T00:00:00.000Z",
    correlationId: "req-1",
    extra: { caseId: "REQ0001234", activity: "Fulfill", email: "a@example.com" },
  });
  const encoded = JSON.stringify(record);
  assert.equal(encoded.includes("REQ0001234"), false);
  assert.equal(encoded.includes("Fulfill"), false);
  assert.equal(encoded.includes("a@example.com"), false);
  assert.equal(record.correlationId, "req-1");
  for (const alert of ALERTS) {
    const drill = alertDrill(alert.id);
    assert.equal(drill.owner, alert.owner);
    assert.equal(drill.blocksCompletedAnalysis, false);
  }
  assert.equal(ASSURANCE.penTest, "not_performed");
  assert.equal(ASSURANCE.soc2TypeI, "not_issued");
  assert.equal(ASSURANCE.soc2TypeII, "not_started");
  assert.equal(ASSURANCE.dpa, "unsigned");
  assert.deepEqual(ASSURANCE.subprocessors, []);
  assert.deepEqual(ASSURANCE.regions, ["eu", "us"]);
  assert.equal(ASSURANCE.securityContact, "unset");
  assert.equal(QUESTIONNAIRE.find((item) => item.control === "pen_test")?.evidence, "not_performed");
  assert.equal(QUESTIONNAIRE.find((item) => item.control === "soc2_type_i")?.evidence, "not_issued");
  assert.equal(PEN_TEST_SCOPE.length, 7);
  assert.equal(PEN_TEST_SCOPE.includes("digest_replay"), true);
  assert.equal(SOC2_CONTROLS.every((control) => control.collected === false), true);
  assert.equal(SOC2_OBSERVATION.started, false);
});
