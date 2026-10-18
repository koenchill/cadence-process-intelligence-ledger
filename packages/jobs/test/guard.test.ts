import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { JOB_CHUNK_CAP_BYTES, JOB_MEMORY_CAP_BYTES, RUNAWAY_MS, admitJob } from "../src/index.ts";
import { LEASE_MS } from "../src/hosting.ts";

test("a job over the pilot ceiling or the lease is not admitted", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0015-job-guard.md"), "utf8");
  assert.equal(adr.includes("The memory cap is the pilot upload ceiling."), true);
  assert.equal(adr.includes("The chunk cap is the pilot chunk ceiling."), true);
  assert.equal(adr.includes("A job that reaches the lease age is stopped."), true);
  assert.equal(adr.includes("The check does not kill a process."), true);
  assert.equal(adr.includes("These caps are not a measured worker benchmark."), true);
  assert.equal(JOB_MEMORY_CAP_BYTES, 2 * 1024 * 1024);
  assert.equal(JOB_CHUNK_CAP_BYTES, 256 * 1024);
  assert.equal(RUNAWAY_MS, LEASE_MS);
  assert.deepEqual(admitJob({ bytes: JOB_MEMORY_CAP_BYTES, elapsedMs: RUNAWAY_MS - 1, chunkBytes: JOB_CHUNK_CAP_BYTES }), { ok: true });
  assert.deepEqual(admitJob({ bytes: JOB_MEMORY_CAP_BYTES + 1, elapsedMs: 0 }), { ok: false, reason: "memory_cap" });
  assert.deepEqual(admitJob({ bytes: 1, elapsedMs: 0, chunkBytes: JOB_CHUNK_CAP_BYTES + 1 }), { ok: false, reason: "chunk_cap" });
  assert.deepEqual(admitJob({ bytes: 1, elapsedMs: RUNAWAY_MS }), { ok: false, reason: "runaway" });
});
