import assert from "node:assert/strict";
import { test } from "node:test";
import type { NormalizedEvent } from "@cadence/domain";
import { chunkEvents, datasetDigest, EventTooLargeError } from "../src/chunks.ts";

function event(activity: string, caseId = "A"): NormalizedEvent {
  return {
    caseId,
    activity,
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt: "2026-01-01T01:00:00.000Z",
    caseStatus: "closed",
  };
}

test("events split into ordered chunks and keep a stable digest", () => {
  const events = [event("one"), event("two"), event("six")];
  const first = chunkEvents([events[0]!], 256);
  const maxBytes = first[0]!.length;
  const chunks = chunkEvents(events, maxBytes);
  assert.equal(chunks.length, 3);
  assert.deepEqual(chunks.flatMap((chunk) => JSON.parse(chunk) as NormalizedEvent[]), events);
  assert.equal(datasetDigest(events), datasetDigest([...events]));
});

test("one event larger than the chunk size is rejected", () => {
  assert.throws(() => chunkEvents([event("wide")], 8), EventTooLargeError);
});
