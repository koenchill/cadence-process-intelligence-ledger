import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { RATE_LIMITS, TENANT_OWNER_FACTOR, TENANT_RATE_LIMITS, createRateLimiter, retryAfterHeader } from "../src/rate-limit.ts";

test("import, scenario save, and evidence preparation each have their own owner window", () => {
  const limiter = createRateLimiter();
  for (let i = 0; i < RATE_LIMITS.import; i += 1) {
    assert.equal(limiter.take("owner-a", "import", 1_000).allowed, true);
  }
  const denied = limiter.take("owner-a", "import", 1_000);
  assert.equal(denied.allowed, false);
  if (denied.allowed) return;
  assert.equal(denied.status, 429);
  assert.equal(denied.retryAfterSeconds, 59);
  assert.deepEqual(retryAfterHeader(denied), { "Retry-After": "59" });
  assert.equal(limiter.take("owner-b", "import", 1_000).allowed, true);
  assert.equal(limiter.take("owner-a", "scenario_save", 1_000).allowed, true);
  assert.equal(limiter.take("owner-a", "evidence_prepare", 1_000).allowed, true);
  assert.equal(limiter.take("owner-a", "import", RATE_LIMITS.windowMs).allowed, true);
});

test("a tenant window stops the next owner and a denial does not spend the other bucket", () => {
  const limiter = createRateLimiter(
    { windowMs: 60_000, import: 2, scenario_save: 2, evidence_prepare: 2 },
    { windowMs: 60_000, import: 3, scenario_save: 3, evidence_prepare: 3 },
  );
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0008-limits.md"), "utf8");
  assert.equal(adr.includes("No gateway is connected."), true);
  assert.equal(adr.includes("The tenant cap is four times the owner cap."), true);
  assert.equal(adr.includes("A denial does not consume the other bucket."), true);
  assert.equal(TENANT_OWNER_FACTOR, 4);
  assert.equal(TENANT_RATE_LIMITS.import, RATE_LIMITS.import * TENANT_OWNER_FACTOR);
  assert.equal(limiter.take("owner-a", "import", 1_000, "tenant-a").allowed, true);
  assert.equal(limiter.take("owner-b", "import", 1_000, "tenant-a").allowed, true);
  assert.equal(limiter.take("owner-c", "import", 1_000, "tenant-a").allowed, true);
  const denied = limiter.take("owner-d", "import", 1_000, "tenant-a");
  assert.equal(denied.allowed, false);
  if (denied.allowed) return;
  assert.equal(denied.retryAfterSeconds, 59);
  assert.deepEqual(retryAfterHeader(denied), { "Retry-After": "59" });
  assert.equal(limiter.take("owner-d", "import", 1_000, "tenant-b").allowed, true);
  assert.equal(limiter.take("owner-d", "import", 1_000, "tenant-b").allowed, true);
  assert.equal(limiter.take("owner-d", "import", 1_000, "tenant-b").allowed, false);
  assert.equal(limiter.take("owner-e", "import", 1_000, "tenant-b").allowed, true);
  assert.throws(() => limiter.take("owner-a", "import", 1_000, " "));
});

test("a missing owner is not given a shared bucket", () => {
  const limiter = createRateLimiter();
  assert.throws(() => limiter.take(" ", "import", 0));
  assert.throws(() => limiter.take("owner-a", "import", -1));
  assert.throws(() => limiter.take("owner-a", "import", 1.5));
});
