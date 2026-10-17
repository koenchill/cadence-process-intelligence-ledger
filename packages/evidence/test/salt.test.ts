import assert from "node:assert/strict";
import { test } from "node:test";
import { commitmentAad, decryptSalt, encryptSalt, SaltDecryptError } from "../src/salt.ts";

test("a salt round-trips only with the same key and bound context", () => {
  const key = Buffer.alloc(32, 7);
  const salt = Buffer.alloc(32, 9);
  const aad = commitmentAad("owner-a", "scenario-1");
  const encrypted = encryptSalt(salt, key, aad);
  const again = encryptSalt(salt, key, aad);
  assert.notEqual(encrypted.ivHex, again.ivHex);
  assert.equal(decryptSalt(encrypted, key, aad).equals(salt), true);
  assert.throws(() => decryptSalt(encrypted, Buffer.alloc(32, 8), aad), SaltDecryptError);
  assert.throws(() => decryptSalt(encrypted, key, commitmentAad("owner-b", "scenario-1")), SaltDecryptError);
  const tampered = { ...encrypted, ciphertextHex: `00${encrypted.ciphertextHex.slice(2)}` };
  assert.throws(() => decryptSalt(tampered, key, aad), SaltDecryptError);
});
