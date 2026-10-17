import assert from "node:assert/strict";
import { test } from "node:test";
import { kaplanMeier } from "../src/kaplan-meier.ts";

test("median is the first time survival reaches one half", () => {
  const result = kaplanMeier([
    { timeMs: 10, event: true },
    { timeMs: 20, event: true },
    { timeMs: 30, event: false },
    { timeMs: 40, event: true },
  ]);
  assert.equal(result.medianMs, 20);
  assert.equal(result.points[0]?.survival, 0.75);
  assert.equal(result.points[1]?.survival, 0.5);
});

test("median stays unset when no case completes", () => {
  const result = kaplanMeier([{ timeMs: 5, event: false }]);
  assert.deepEqual(result.points, []);
  assert.equal(result.medianMs, null);
});
