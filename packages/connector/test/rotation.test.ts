import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { hashCaseKey } from "../src/case-key.ts";
import { hashCurrentCaseKey, rotateCaseKey, type CaseKeyVersion } from "../src/index.ts";

test("rotation starts a new dataset version and does not rewrite the previous hashes", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0016-case-key.md"), "utf8");
  assert.equal(adr.includes("A case key is rotated into a new dataset version."), true);
  assert.equal(adr.includes("The previous version is not rewritten."), true);
  assert.equal(adr.includes("A retired key cannot hash a new case."), true);
  assert.equal(adr.includes("No key management service is connected."), true);
  const previous: CaseKeyVersion = { id: "key-1", secret: Buffer.alloc(32, 1), status: "current" };
  const next: CaseKeyVersion = { id: "key-2", secret: Buffer.alloc(32, 2), status: "current" };
  const raw = "REQ0001234";
  const previousHashes = [hashCaseKey(previous.secret, raw)];
  const rotated = rotateCaseKey({ previous, next, rawCaseKeys: [raw], previousHashes });
  assert.deepEqual(rotated.previousHashes, previousHashes);
  assert.notEqual(rotated.nextHashes[0], previousHashes[0]);
  assert.equal(rotated.retiredKeyId, "key-1");
  assert.equal(JSON.stringify(rotated).includes(raw), false);
  assert.throws(() => hashCurrentCaseKey({ ...previous, status: "retired" }, raw));
  assert.throws(() => rotateCaseKey({ previous, next: { ...next, id: previous.id }, rawCaseKeys: [raw], previousHashes }));
});
