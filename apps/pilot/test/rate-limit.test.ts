import assert from "node:assert/strict";
import { test } from "node:test";
import { RATE_LIMITS, createRateLimiter, retryAfterHeader } from "../src/rate-limit.ts";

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

test("a missing owner is not given a shared bucket", () => {
  const limiter = createRateLimiter();
  assert.throws(() => limiter.take(" ", "import", 0));
  assert.throws(() => limiter.take("owner-a", "import", -1));
  assert.throws(() => limiter.take("owner-a", "import", 1.5));
});
