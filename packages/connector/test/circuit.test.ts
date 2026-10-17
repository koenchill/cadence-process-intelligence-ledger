import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CIRCUIT, admitCall, closedCircuit, recordOutcome } from "../src/index.ts";

test("five failures open the circuit, and the half-open probe is a single call", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0007-resilience.md"), "utf8");
  assert.equal(adr.includes("A dependency call waits at most five seconds."), true);
  assert.equal(adr.includes("Five consecutive failures open the circuit."), true);
  assert.equal(adr.includes("The next probe waits thirty seconds, and only one probe runs."), true);
  assert.equal(adr.includes("No external system is called by this check."), true);
  assert.equal(CIRCUIT.dependencyTimeoutMs, 5_000);
  assert.equal(CIRCUIT.cooldownMs, 30_000);
  let state = closedCircuit();
  for (let attempt = 0; attempt < 4; attempt += 1) state = recordOutcome(state, "failed", 1_000 + attempt);
  assert.equal(state.status, "closed");
  state = recordOutcome(state, "timed_out", 2_000);
  assert.deepEqual(state, { status: "open", consecutiveFailures: 5, openedAt: 2_000 });
  assert.equal(admitCall(state, 2_000 + 29_999).admit, false);
  const probe = admitCall(state, 2_000 + 30_000);
  assert.equal(probe.admit, true);
  assert.equal(probe.state.status, "half_open");
  assert.equal(admitCall(probe.state, 2_000 + 30_000).admit, false);
  assert.equal(recordOutcome(probe.state, "failed", 40_000).status, "open");
  assert.equal(recordOutcome(probe.state, "ok", 40_000).status, "closed");
  assert.equal(recordOutcome(probe.state, "ok", 40_000).consecutiveFailures, 0);
});
