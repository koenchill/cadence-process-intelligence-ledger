import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINE_VERSION, InvalidWindowError, validateImport } from "../src/index.ts";

const window = {
  windowStart: "2026-01-01T00:00:00Z",
  windowEnd: "2026-01-31T00:00:00Z",
};

test("accepts a zoned event and stamps the engine version", () => {
  const result = validateImport(
    [
      {
        caseId: "A",
        activity: "Approve",
        startedAt: "2026-01-02T10:00:00-05:00",
        completedAt: "2026-01-02T12:00:00-05:00",
        resource: "sam",
      },
    ],
    window,
  );
  assert.equal(result.engineVersion, ENGINE_VERSION);
  assert.equal(result.rejectedCount, 0);
  assert.equal(result.events[0]?.startedAt, "2026-01-02T15:00:00.000Z");
  assert.equal(result.events[0]?.caseStatus, "closed");
});

test("counts each rejection reason", () => {
  const result = validateImport(
    [
      { caseId: " ", activity: "Approve", startedAt: "2026-01-02T00:00:00Z", completedAt: "2026-01-02T01:00:00Z" },
      { caseId: "A", activity: "Approve", startedAt: "2026-01-02T00:00:00", completedAt: "2026-01-02T01:00:00Z" },
      { caseId: "A", activity: "Approve", startedAt: "2026-01-02T02:00:00Z", completedAt: "2026-01-02T01:00:00Z" },
      { caseId: "A", activity: "Approve", startedAt: "2025-12-31T23:00:00Z", completedAt: "2026-01-02T01:00:00Z" },
      { caseId: "B", activity: "Approve", startedAt: "2026-01-03T00:00:00Z", completedAt: "2026-01-03T01:00:00Z" },
      { caseId: "B", activity: "Approve", startedAt: "2026-01-03T00:00:00+00:00", completedAt: "2026-01-03T01:00:00Z" },
      { caseId: "C", activity: "Approve", startedAt: "2026-01-04T00:00:00Z", completedAt: "2026-01-04T01:00:00Z", caseStatus: "open" },
      { caseId: "C", activity: "Review", startedAt: "2026-01-04T02:00:00Z", completedAt: "2026-01-04T03:00:00Z", caseStatus: "closed" },
    ],
    window,
  );
  assert.equal(result.rejections.missing_identifier, 1);
  assert.equal(result.rejections.missing_timezone, 1);
  assert.equal(result.rejections.invalid_interval, 1);
  assert.equal(result.rejections.outside_window, 1);
  assert.equal(result.rejections.duplicate, 1);
  assert.equal(result.rejections.inconsistent_case_status, 2);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0]?.caseId, "B");
});

test("a window without a timezone is a caller error", () => {
  assert.throws(
    () => validateImport([], { windowStart: "2026-01-01T00:00:00", windowEnd: "2026-01-02T00:00:00Z" }),
    InvalidWindowError,
  );
});
