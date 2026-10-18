import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CONNECTOR_BUDGET, createConnectorBudget } from "../src/index.ts";

test("a tenant connector budget is sixty calls and the next tenant is separate", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0008-limits.md"), "utf8");
  assert.equal(adr.includes("The connector budget is 60 calls per tenant per 60 seconds."), true);
  assert.equal(adr.includes("It does not call ServiceNow."), true);
  assert.equal(CONNECTOR_BUDGET.calls, 60);
  assert.equal(CONNECTOR_BUDGET.windowMs, 60_000);
  const budget = createConnectorBudget({ windowMs: 60_000, calls: 2 });
  assert.equal(budget.take("tenant-a", 1_000).allowed, true);
  assert.equal(budget.take("tenant-a", 1_000).allowed, true);
  const denied = budget.take("tenant-a", 1_000);
  assert.equal(denied.allowed, false);
  if (denied.allowed) return;
  assert.equal(denied.retryAfterSeconds, 59);
  assert.equal(budget.take("tenant-b", 1_000).allowed, true);
  assert.equal(budget.take("tenant-a", 60_000).allowed, true);
  assert.throws(() => budget.take(" ", 0));
});
