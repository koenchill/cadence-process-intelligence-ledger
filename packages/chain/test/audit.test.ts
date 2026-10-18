import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { contractAuditFindings } from "../src/audit.ts";
import { CONNECTED_NETWORK, NETWORK_CRITERIA, PRODUCTION_NETWORK } from "../src/network.ts";

test("the contract audit finds no upgrade path and the production network is OP Mainnet", () => {
  const root = dirname(fileURLToPath(import.meta.url));
  const source = readFileSync(join(root, "../src/ProcessEvidence.sol"), "utf8");
  const adr = readFileSync(join(root, "../../../docs/adr/0005-attestation.md"), "utf8");
  assert.deepEqual(contractAuditFindings(source), []);
  assert.equal(PRODUCTION_NETWORK.name, "op-mainnet");
  assert.equal(PRODUCTION_NETWORK.chainId, 10);
  assert.equal(PRODUCTION_NETWORK.deployed, false);
  assert.equal(PRODUCTION_NETWORK.custody, "customer-held");
  assert.equal(CONNECTED_NETWORK.name, "sepolia");
  assert.equal(CONNECTED_NETWORK.deployed, false);
  assert.deepEqual(NETWORK_CRITERIA, ["fee", "finality", "data_availability", "customer_policy", "custody"]);
  for (const phrase of [
    "The production network is OP Mainnet.",
    "Mainnet is not the attestation network.",
    "No contract is deployed.",
    "A tenant must opt in before a digest is checked.",
    "A replayed receipt and a revoked signer stay unverified.",
    "The pinned runtime bytecode hash is computed from LF source.",
    "A Windows checkout does not change that hash.",
  ]) {
    assert.equal(adr.includes(phrase), true, phrase);
  }
});
