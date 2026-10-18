import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { privateKeyToAccount } from "viem/accounts";
import {
  approveWalletBinding,
  proposeWalletBinding,
  rolesFromWallet,
  signerMigration,
  walletChallenge,
} from "../src/index.ts";

const TEST_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

test("a signed challenge needs tenant-admin approval, and the address grants no role", async () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  const adr = readFileSync(join(root, "docs/adr/0012-wallet.md"), "utf8");
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../src/binding.ts"), "utf8");
  assert.equal(adr.includes("A reviewer wallet is bound by a signed challenge and a tenant-admin approval."), true);
  assert.equal(adr.includes("Wallet possession alone grants no role."), true);
  assert.equal(adr.includes("Offboarding opens a signer-migration task."), true);
  assert.equal(adr.includes("No contract transaction is sent."), true);
  assert.equal(source.includes("sendTransaction"), false);
  assert.equal(source.includes("writeContract"), false);
  const account = privateKeyToAccount(TEST_KEY);
  const fields = { tenantId: "tenant-a", subject: "reviewer-1", nonce: "nonce-1" };
  const signature = await account.signMessage({ message: walletChallenge(fields) });
  const proposed = await proposeWalletBinding({ ...fields, address: account.address, signature });
  assert.equal(proposed.ok, true);
  if (!proposed.ok) return;
  assert.deepEqual(approveWalletBinding({ proposal: proposed.proposal, approverCanManageMembers: false, seenNonces: [] }), {
    ok: false,
    reason: "missing_role",
  });
  const approved = approveWalletBinding({ proposal: proposed.proposal, approverCanManageMembers: true, seenNonces: [] });
  assert.equal(approved.ok, true);
  assert.deepEqual(rolesFromWallet(), []);
  const nonceKey = `${fields.tenantId}\u001f${fields.subject}\u001f${fields.nonce}`;
  assert.deepEqual(approveWalletBinding({ proposal: proposed.proposal, approverCanManageMembers: true, seenNonces: [nonceKey] }), {
    ok: false,
    reason: "replayed",
  });
  const flipped = `0x${signature.slice(2, -1)}${signature.endsWith("a") ? "b" : "a"}` as const;
  assert.deepEqual(await proposeWalletBinding({ ...fields, address: account.address, signature: flipped }), {
    ok: false,
    reason: "bad_signature",
  });
  assert.deepEqual(signerMigration({ bound: true, disabled: true }), { access: "revoked", task: "signer_migration" });
  assert.deepEqual(signerMigration({ bound: true, disabled: false }), { access: "unchanged", task: null });
});
