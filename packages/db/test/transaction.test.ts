import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { SERIALIZATION_ATTEMPTS, admitWork, serializationAttempt } from "../src/index.ts";

test("a database transaction does not stay open across an HTTP or wallet call", () => {
  const adr = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../docs/adr/0018-transaction.md"), "utf8");
  assert.equal(adr.includes("A database transaction cannot stay open across an HTTP call."), true);
  assert.equal(adr.includes("A database transaction cannot stay open across a wallet call."), true);
  assert.equal(adr.includes("An external call cannot stay open across a database transaction."), true);
  assert.equal(adr.includes("A serialization failure may be retried three times."), true);
  assert.equal(adr.includes("The check does not open a connection."), true);
  assert.equal(SERIALIZATION_ATTEMPTS, 3);
  assert.deepEqual(admitWork({ transactionOpen: true, externalCallOpen: false, next: "http" }), { ok: false, reason: "transaction_open" });
  assert.deepEqual(admitWork({ transactionOpen: true, externalCallOpen: false, next: "wallet" }), { ok: false, reason: "transaction_open" });
  assert.deepEqual(admitWork({ transactionOpen: false, externalCallOpen: true, next: "database" }), { ok: false, reason: "transaction_open" });
  assert.deepEqual(admitWork({ transactionOpen: true, externalCallOpen: false, next: "database" }), { ok: true });
  assert.deepEqual(admitWork({ transactionOpen: false, externalCallOpen: false, next: "http" }), { ok: true });
  serializationAttempt(1);
  serializationAttempt(3);
  assert.throws(() => serializationAttempt(4));
});
