import assert from "node:assert/strict";
import { test } from "node:test";
import { median, percentile } from "../src/percentile.ts";

test("type-7 percentile matches a hand interpolation", () => {
  const sorted = [24, 24, 48, 120];
  assert.equal(percentile(sorted, 0.5), 36);
  assert.equal(Math.round((percentile(sorted, 0.99) ?? 0) * 100), 11784);
  assert.equal(median([24, 48, 120]), 48);
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([10], 0.99), 10);
});
