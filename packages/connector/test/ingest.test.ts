import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { validateImport } from "@cadence/domain";
import { hashCaseKey } from "../src/case-key.ts";
import { decidePublication, ingestChanges, type StateChange } from "../src/ingest.ts";
import { readFloor, retryDelayMs, SERVICENOW_REQUEST_V1, type Mapping } from "../src/mapping.ts";

const key = Buffer.alloc(32, 7);
const rawCaseKey = "REQ0001234";

test("a closed request becomes one interval and stays unpublished until the counts are signed", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0002-connector.md"), "utf8");
  for (const phrase of [
    "The first connector is read-only ServiceNow request workflows.",
    "No ServiceNow instance is connected.",
    "Case keys use sha256-case-key-v1.",
    "Drift pauses publication, not ingestion.",
  ]) {
    assert.equal(adr.includes(phrase), true, phrase);
  }
  const result = ingestChanges(run([start("evt-1", "2026-01-02T00:00:00.000Z"), complete("evt-2", "2026-01-02T02:00:00.000Z")]));
  assert.equal(result.accepted, 2);
  assert.equal(result.excluded, 0);
  assert.equal(result.duplicate, 0);
  assert.equal(result.correction, 0);
  assert.equal(result.intervals.length, 1);
  assert.equal(result.intervals[0]?.caseStatus, "closed");
  assert.equal(result.intervals[0]?.activity, "Fulfill");
  assert.equal(result.intervals[0]?.caseId, hashCaseKey(key, rawCaseKey));
  assert.equal(JSON.stringify(result).includes(rawCaseKey), false);
  assert.equal(validateImport(result.intervals, { windowStart: "2026-01-01T00:00:00.000Z", windowEnd: "2026-01-03T00:00:00.000Z" }).rejectedCount, 0);
  assert.deepEqual(decidePublication({ signed: false, driftCount: 0 }), { publish: false, reason: "unsigned" });
  assert.deepEqual(decidePublication({ signed: true, driftCount: 0 }), { publish: true });
  const otherKey = hashCaseKey(Buffer.alloc(32, 8), rawCaseKey);
  assert.notEqual(otherKey, result.intervals[0]?.caseId);
});

test("an open request is imported open, and a complete without a start is quarantined", () => {
  const open = ingestChanges(run([start("evt-1", "2026-01-02T00:00:00.000Z")]));
  assert.equal(open.intervals[0]?.caseStatus, "open");
  assert.equal(open.intervals[0]?.completedAt, "2026-01-03T00:00:00.000Z");
  const missing = ingestChanges(run([complete("evt-2", "2026-01-02T02:00:00.000Z")]));
  assert.equal(missing.excluded, 1);
  assert.equal(missing.intervals.length, 0);
  assert.equal(missing.quarantine[0]?.reason, "missing_start");
});

test("an unmapped state quarantines the case, and a new field pauses publication only", () => {
  const unmapped = ingestChanges(
    run([
      start("evt-1", "2026-01-02T00:00:00.000Z"),
      { ...complete("evt-2", "2026-01-02T02:00:00.000Z"), state: "Awaiting Vendor" },
    ]),
  );
  assert.equal(unmapped.accepted, 0);
  assert.equal(unmapped.excluded, 2);
  assert.equal(unmapped.events.length, 0);
  assert.equal(unmapped.quarantine.every((item) => item.reason === "unmapped_state"), true);
  assert.equal(unmapped.drift.some((alert) => alert.kind === "unmapped_state" && alert.detail === "Awaiting Vendor"), true);
  assert.deepEqual(decidePublication({ signed: true, driftCount: unmapped.drift.length }), { publish: false, reason: "drift" });

  const drifted = ingestChanges(
    run([
      {
        ...start("evt-1", "2026-01-02T00:00:00.000Z"),
        fields: { ...fields("evt-1", "Work in Progress"), priority: "1" },
      },
      complete("evt-2", "2026-01-02T02:00:00.000Z"),
    ]),
  );
  assert.equal(drifted.accepted, 2);
  assert.equal(drifted.drift.some((alert) => alert.kind === "new_field" && alert.detail === "priority"), true);
  assert.equal(drifted.intervals.length, 1);
});

test("overlap deduplicates a stored version and counts a newer version as a correction", () => {
  const caseKey = hashCaseKey(key, rawCaseKey);
  const prior = [
    {
      sourceEventId: "evt-1",
      sourceVersion: 1,
      caseKey,
      activity: "Fulfill",
      lifecycle: "start" as const,
      occurredAt: "2026-01-02T00:00:00.000Z",
    },
  ];
  const cursor = "2026-01-02T00:00:00.000Z";
  assert.equal(readFloor(cursor, 60_000, "2026-01-01T00:00:00.000Z"), "2026-01-01T23:59:00.000Z");
  const duplicate = ingestChanges({
    ...run([start("evt-1", "2026-01-02T00:00:00.000Z")]),
    cursor,
    overlapMs: 60_000,
    prior,
  });
  assert.equal(duplicate.duplicate, 1);
  assert.equal(duplicate.accepted, 0);
  const correction = ingestChanges({
    ...run([{ ...start("evt-1", "2026-01-02T00:30:00.000Z"), sourceVersion: 2 }]),
    cursor,
    overlapMs: 60_000,
    prior,
  });
  assert.equal(correction.correction, 1);
  assert.equal(correction.accepted, 0);
  assert.equal(correction.cursorPosition, "2026-01-02T00:30:00.000Z");
});

test("an older version that arrives after a newer one does not replace it", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0002-connector.md"), "utf8");
  assert.equal(adr.includes("Events are ordered by source version before they are counted."), true);
  assert.equal(adr.includes("An older version that arrives after a stored newer version is a duplicate."), true);
  const newerFirst = { ...start("evt-1", "2026-01-02T00:00:00.000Z"), sourceVersion: 2 };
  const older = start("evt-1", "2026-01-02T00:00:00.000Z");
  const ordered = ingestChanges(run([newerFirst, complete("evt-2", "2026-01-02T02:00:00.000Z"), older]));
  assert.equal(ordered.accepted, 2);
  assert.equal(ordered.correction, 1);
  assert.equal(ordered.duplicate, 0);
  assert.deepEqual(
    ordered.events.map((event) => [event.sourceEventId, event.sourceVersion]),
    [
      ["evt-1", 1],
      ["evt-1", 2],
      ["evt-2", 1],
    ],
  );
  const prior = [
    {
      sourceEventId: "evt-1",
      sourceVersion: 2,
      caseKey: hashCaseKey(key, rawCaseKey),
      activity: "Fulfill",
      lifecycle: "start" as const,
      occurredAt: "2026-01-02T00:00:00.000Z",
    },
  ];
  const late = ingestChanges({ ...run([older]), prior });
  assert.equal(late.duplicate, 1);
  assert.equal(late.accepted, 0);
  assert.equal(late.correction, 0);
  assert.equal(late.events.length, 0);
  assert.equal(prior[0]?.sourceVersion, 2);
});

test("a renamed field is one alert, and retries stop after five attempts", () => {
  const mapping: Mapping = {
    ...SERVICENOW_REQUEST_V1,
    renames: [{ from: "state", to: "stage" }],
  };
  const renamed = ingestChanges(
    run([
      {
        ...start("evt-1", "2026-01-02T00:00:00.000Z"),
        fields: { ...fields("evt-1", "Work in Progress"), stage: "Work in Progress" },
      },
    ], mapping),
  );
  const withoutState = { ...fields("evt-1", "Work in Progress") };
  delete withoutState.state;
  const dropped = ingestChanges(
    run([
      {
        ...start("evt-1", "2026-01-02T00:00:00.000Z"),
        fields: { ...withoutState, stage: "Work in Progress" },
      },
    ], mapping),
  );
  assert.deepEqual(dropped.drift, [{ kind: "renamed_field", detail: "state→stage" }]);
  assert.equal(renamed.drift.some((alert) => alert.kind === "new_field"), true);
  assert.equal(retryDelayMs(1, 1_500), 1_500);
  assert.equal(retryDelayMs(5, 1_000), 16_000);
  assert.throws(() => retryDelayMs(6, 1_000), TypeError);
});

function run(changes: readonly StateChange[], mapping: Mapping = SERVICENOW_REQUEST_V1) {
  return {
    mapping,
    key,
    windowStart: "2026-01-01T00:00:00.000Z",
    windowEnd: "2026-01-03T00:00:00.000Z",
    receivedAt: "2026-01-03T00:00:00.000Z",
    overlapMs: 0,
    cursor: null,
    changes,
    prior: [],
  };
}

function start(id: string, occurredAt: string): StateChange {
  return {
    sourceEventId: id,
    sourceVersion: 1,
    rawCaseKey,
    state: "Work in Progress",
    occurredAt,
    fields: fields(id, "Work in Progress"),
  };
}

function complete(id: string, occurredAt: string): StateChange {
  return {
    sourceEventId: id,
    sourceVersion: 1,
    rawCaseKey,
    state: "Closed Complete",
    occurredAt,
    fields: fields(id, "Closed Complete"),
  };
}

function fields(id: string, state: string): Record<string, unknown> {
  return {
    sys_id: id,
    sys_mod_count: 1,
    number: rawCaseKey,
    state,
    sys_updated_on: "2026-01-02T00:00:00.000Z",
  };
}
