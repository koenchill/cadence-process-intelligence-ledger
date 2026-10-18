import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { useSecret } from "../src/index.ts";

test("an expired secret reference is refused and the secret value is not an argument", () => {
  const root = dirname(fileURLToPath(import.meta.url));
  const adr = readFileSync(join(root, "../../../docs/adr/0017-secrets.md"), "utf8");
  const source = readFileSync(join(root, "../src/secret.ts"), "utf8");
  assert.equal(adr.includes("An expired secret reference is refused."), true);
  assert.equal(adr.includes("The secret value is not an argument."), true);
  assert.equal(adr.includes("Equal to the expiry is expired."), true);
  assert.equal(adr.includes("No secret store is connected."), true);
  assert.equal(source.includes("value:"), false);
  assert.equal(source.includes("secretBytes"), false);
  const reference = { id: "connector-1", expiresAtMs: 1_000 };
  assert.deepEqual(useSecret(reference, 999), { ok: true });
  assert.deepEqual(useSecret(reference, 1_000), { ok: false, reason: "expired" });
  assert.equal(JSON.stringify(useSecret(reference, 1_000)).includes("s3cr3t"), false);
  assert.throws(() => useSecret({ id: " ", expiresAtMs: 1_000 }, 0));
});
