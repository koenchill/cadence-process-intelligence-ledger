import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { reproductionFixture, traceAttributes } from "../src/index.ts";

test("a reproduction fixture keeps the trace ids and drops the event", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0010-debugging.md"), "utf8");
  assert.equal(adr.includes("A diagnostic grant lasts fifteen minutes."), true);
  assert.equal(adr.includes("A longer grant does not open."), true);
  assert.equal(adr.includes("A reproduction fixture keeps the request, job, and deploy ids."), true);
  assert.equal(adr.includes("Event content is not a fixture field."), true);
  assert.equal(adr.includes("No log collector is connected."), true);
  const trace = traceAttributes({ requestId: "req-1", jobId: "job-1", deployId: "deploy-1", tenantId: "tenant-a", engineVersion: "1.0.0" });
  const fixture = reproductionFixture({
    requestId: "req-1",
    jobId: "job-1",
    deployId: "deploy-1",
    tenantId: "tenant-a",
    engineVersion: "1.0.0",
    eventCount: 2,
    rejectionCount: 1,
    message: "import_rejected",
    caseId: "REQ0001234",
    events: [{ activity: "Fulfill" }],
  });
  assert.equal(fixture.request_id, trace.request_id);
  assert.equal(fixture.job_id, trace.job_id);
  assert.equal(fixture.deploy_id, trace.deploy_id);
  const encoded = JSON.stringify(fixture);
  assert.equal(encoded.includes("REQ0001234"), false);
  assert.equal(encoded.includes("Fulfill"), false);
  assert.throws(() => reproductionFixture({
    requestId: "req-1",
    deployId: "deploy-1",
    tenantId: "tenant-a",
    engineVersion: "1.0.0",
    eventCount: 1,
    rejectionCount: 0,
    message: "Case REQ0001234 failed",
  }));
});
