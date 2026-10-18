import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { LIMITS } from "../src/limits.ts";

test("the published contract is not served, and its quotas are the pilot limits", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  const adr = readFileSync(join(root, "docs/adr/0013-api.md"), "utf8");
  const spec = JSON.parse(readFileSync(join(root, "docs/openapi.json"), "utf8")) as {
    openapi: string;
    servers: unknown[];
    "x-cadence-served": boolean;
    "x-cadence-quotas": {
      maxUploadBytes: number;
      maxEvents: number;
      maxActivities: number;
      maxDatasetsPerOwner: number;
    };
    info: { description: string };
    paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
    components: { schemas: { Error: { properties: { code: { enum: string[] } } } } };
  };
  assert.equal(adr.includes("No HTTP server is connected."), true);
  assert.equal(adr.includes("A removed field stays available for one engine version."), true);
  assert.equal(adr.includes("List results use a cursor."), true);
  assert.equal(adr.includes("The spec does not set a page size."), true);
  assert.equal(adr.includes("Quotas stay the pilot limits."), true);
  assert.equal(spec.openapi, "3.1.0");
  assert.equal(spec["x-cadence-served"], false);
  assert.deepEqual(spec.servers, []);
  assert.equal(spec.info.description.includes("No HTTP server is connected."), true);
  assert.equal(spec.info.description.includes("The spec does not set a page size."), true);
  assert.equal(JSON.stringify(spec).includes("limit"), false);
  assert.deepEqual(spec["x-cadence-quotas"], {
    maxUploadBytes: LIMITS.maxUploadBytes,
    maxEvents: LIMITS.maxEvents,
    maxActivities: LIMITS.maxActivities,
    maxDatasetsPerOwner: LIMITS.maxDatasetsPerOwner,
  });
  assert.equal(spec.paths["/v1/ingestion-runs"]?.post?.responses["202"] !== undefined, true);
  assert.equal(spec.paths["/v1/ingestion-runs"]?.post?.responses["409"] !== undefined, true);
  assert.equal(spec.paths["/v1/jobs/{id}"]?.get?.responses["404"] !== undefined, true);
  assert.equal(spec.paths["/v1/processes/{id}/analyses"]?.get?.responses["200"] !== undefined, true);
  assert.equal(spec.paths["/v1/scenarios/{id}/reviews"]?.post?.responses["403"] !== undefined, true);
  assert.equal(spec.paths["/v1/scenarios/{id}/reviews"]?.post?.responses["412"] !== undefined, true);
  assert.equal(spec.paths["/v1/scenarios/{id}/actions"]?.post?.responses["202"] !== undefined, true);
  assert.equal(spec.paths["/v1/scenarios/{id}/realizations"]?.post?.responses["422"] !== undefined, true);
  assert.equal(spec.paths["/v1/evidence/{id}"]?.get?.responses["200"] !== undefined, true);
  assert.equal(spec.paths["/v1/attestations/{id}"]?.get?.responses["200"] !== undefined, true);
  assert.equal(spec.paths["/v1/datasets/{id}"]?.delete?.responses["204"] !== undefined, true);
  assert.equal(spec.paths["/v1/datasets/{id}"]?.delete?.responses["409"] !== undefined, true);
  for (const code of ["self_review", "legal_hold", "window_overlap", "missing_role"]) {
    assert.equal(spec.components.schemas.Error.properties.code.enum.includes(code), true, code);
  }
});
