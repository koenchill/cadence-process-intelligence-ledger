import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claim, complete, deadLetter, enqueue, fail, heartbeat, openJobs, tenantFromJob } from "../src/lease.ts";

test("a crashed worker cannot finish a job another worker has reclaimed", () => {
  const db = openJobs(join(mkdtempSync(join(tmpdir(), "cadence-jobs-")), "jobs.sqlite"));
  enqueue(db, {
    id: "job-1",
    tenantId: "tenant-a",
    kind: "analyze",
    payload: { tenant_id: "tenant-b", caseId: "CASE-9" },
    nowMs: 0,
  });
  const first = claim(db, "worker-1", 0, 1_000);
  assert.ok(first);
  if (!first) return;
  assert.equal(first.fence, 1);
  assert.equal(tenantFromJob(first), "tenant-a");
  const renewed = heartbeat(db, first.id, first.fence, "worker-1", 900, 1_000);
  assert.equal(renewed.ok, true);
  assert.equal(claim(db, "worker-2", 1_000, 1_000), null);

  const second = claim(db, "worker-2", 1_900, 1_000);
  assert.ok(second);
  if (!second) return;
  assert.equal(second.fence, 2);
  assert.equal(second.tenantId, "tenant-a");
  assert.equal(complete(db, first.id, first.fence, "worker-1").ok, false);
  assert.equal(complete(db, second.id, second.fence, "worker-2").ok, true);
  const replay = complete(db, second.id, second.fence, "worker-2");
  assert.equal(replay.ok, false);
  if (replay.ok) return;
  assert.equal(replay.reason, "finished");
  db.close();
});

test("one tenant cannot take every claim while another tenant is waiting", () => {
  const db = openJobs(join(mkdtempSync(join(tmpdir(), "cadence-fair-")), "jobs.sqlite"));
  enqueue(db, { id: "a1", tenantId: "tenant-a", kind: "analyze", payload: {}, nowMs: 1 });
  enqueue(db, { id: "b1", tenantId: "tenant-b", kind: "analyze", payload: {}, nowMs: 2 });
  enqueue(db, { id: "a2", tenantId: "tenant-a", kind: "analyze", payload: {}, nowMs: 3 });
  const first = claim(db, "worker-1", 10, 1_000);
  const second = claim(db, "worker-1", 10, 1_000);
  assert.equal(first?.id, "a1");
  assert.equal(second?.id, "b1");
  assert.equal(claim(db, "worker-1", 10, 1_000), null);
  assert.equal(complete(db, "a1", 1, "worker-1").ok, true);
  assert.equal(claim(db, "worker-1", 10, 1_000)?.id, "a2");
  db.close();
});

test("the last failed attempt is a dead letter, and a retry does not run it twice", () => {
  const db = openJobs(join(mkdtempSync(join(tmpdir(), "cadence-dead-")), "jobs.sqlite"));
  enqueue(db, { id: "job-1", tenantId: "tenant-a", kind: "analyze", payload: {}, nowMs: 0, maxAttempts: 2 });
  const first = claim(db, "worker-1", 0, 1_000);
  assert.equal(first?.attempts, 1);
  const retry = fail(db, "job-1", 1, "worker-1", 10, "boom");
  assert.deepEqual(retry, { ok: true, state: "queued" });
  const second = claim(db, "worker-2", 10, 1_000);
  assert.equal(second?.fence, 2);
  assert.equal(second?.attempts, 2);
  assert.equal(fail(db, "job-1", 1, "worker-1", 20, "stale").ok, false);
  const dead = fail(db, "job-1", 2, "worker-2", 20, "boom");
  assert.deepEqual(dead, { ok: true, state: "dead" });
  const letter = deadLetter(db, "job-1");
  assert.equal(letter?.reason, "boom");
  assert.equal(letter?.attempts, 2);
  assert.equal(claim(db, "worker-3", 30, 1_000), null);
  db.close();
});

test("a worker that dies on its last attempt leaves a dead letter", () => {
  const db = openJobs(join(mkdtempSync(join(tmpdir(), "cadence-crash-")), "jobs.sqlite"));
  enqueue(db, { id: "job-1", tenantId: "tenant-a", kind: "analyze", payload: {}, nowMs: 0, maxAttempts: 1 });
  assert.equal(claim(db, "worker-1", 0, 1_000)?.fence, 1);
  assert.equal(claim(db, "worker-2", 1_000, 1_000), null);
  const letter = deadLetter(db, "job-1");
  assert.equal(letter?.reason, "attempts_exhausted");
  assert.equal(letter?.attempts, 1);
  db.close();
});
