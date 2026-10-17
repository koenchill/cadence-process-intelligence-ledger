import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { METRIC_NAMES, TELEMETRY_SINK, recordMetric } from "../src/index.ts";

test("a metric keeps the named value and drops event content", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0006-launch.md"), "utf8");
  assert.equal(adr.includes("No metric collector is connected."), true);
  assert.equal(adr.includes("Record content is not a metric label."), true);
  assert.equal(TELEMETRY_SINK.collector, "not_connected");
  assert.equal(METRIC_NAMES.length, 10);
  const point = recordMetric({
    name: "import_rejection",
    value: 2,
    labels: {
      tenant_id: "tenant-a",
      engine_version: "1.0.0",
      reason: "unmapped_state",
      caseId: "REQ0001234",
      activity: "Fulfill",
      email: "a@example.com",
    },
  });
  const encoded = JSON.stringify(point);
  assert.equal(point.value, 2);
  assert.deepEqual(point.labels, { tenant_id: "tenant-a", engine_version: "1.0.0", reason: "unmapped_state" });
  assert.equal(encoded.includes("REQ0001234"), false);
  assert.equal(encoded.includes("Fulfill"), false);
  assert.equal(encoded.includes("a@example.com"), false);
  assert.throws(() => recordMetric({ name: "case_duration", value: 1 }));
  assert.throws(() => recordMetric({ name: "wallet_error", value: 1, labels: { reason: "REQ0001234" } }));
  assert.throws(() => recordMetric({ name: "analysis_duration_ms", value: Number.NaN }));
});
