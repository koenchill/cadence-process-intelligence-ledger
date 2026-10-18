import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { HOSTING, requireRegion } from "../src/hosting.ts";
import { traceAttributes } from "../src/trace.ts";

test("the host is Cloudflare, with an explicit eu or us region", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0001-hosting.md"), "utf8");
  assert.equal(HOSTING.platform, "cloudflare");
  assert.equal(HOSTING.database, "postgresql-hyperdrive");
  assert.deepEqual(HOSTING.regions, ["eu", "us"]);
  assert.equal(requireRegion("eu"), "eu");
  assert.equal(requireRegion("us"), "us");
  assert.throws(() => requireRegion("ap"), TypeError);
  for (const phrase of [
    "The commercial host is Cloudflare: Workers, Queues, R2, and PostgreSQL through Hyperdrive.",
    "Regions are eu and us. A tenant has no default region.",
    "AWS is not added.",
    "No Cloudflare account is connected.",
  ]) {
    assert.equal(adr.includes(phrase), true, phrase);
  }
});

test("a trace keeps request, job, and deploy ids and drops event content", () => {
  const attributes = traceAttributes({
    requestId: "req-1",
    jobId: "job-1",
    deployId: "deploy-1",
    tenantId: "tenant-a",
    engineVersion: "1.0.0",
    extra: { caseId: "CASE-9", activity: "Approve", email: "a@example.com", events: [{ activity: "Approve" }] },
  });
  assert.deepEqual(attributes, {
    request_id: "req-1",
    job_id: "job-1",
    deploy_id: "deploy-1",
    tenant_id: "tenant-a",
    engine_version: "1.0.0",
  });
  const encoded = JSON.stringify(attributes);
  assert.equal(encoded.includes("CASE-9"), false);
  assert.equal(encoded.includes("Approve"), false);
  assert.equal(encoded.includes("a@example.com"), false);
  assert.throws(() => traceAttributes({ requestId: " ", deployId: "deploy-1" }), TypeError);
});
