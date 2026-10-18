import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Hex } from "viem";
import { compileProcessEvidence } from "../src/compile.ts";
import { CONNECTED_NETWORK } from "../src/network.ts";
import { sepoliaDeployPreconditions } from "../src/readiness.ts";

const EXPECTED_RUNTIME_CODE_HASH = "0x92af832ffe6b5e74d081e4cf7e4452ad9ff88250fff7570a0639087ce72cf0f1" as Hex;

const root = dirname(fileURLToPath(import.meta.url));

test("Sepolia deploy preconditions match the pin and do not deploy", () => {
  const adr = readFileSync(join(root, "../../../docs/adr/0005-attestation.md"), "utf8");
  const source = readFileSync(join(root, "../src/readiness.ts"), "utf8");
  const pinSource = readFileSync(join(root, "verifier.test.ts"), "utf8");
  assert.equal(pinSource.includes(EXPECTED_RUNTIME_CODE_HASH), true);
  for (const phrase of [
    "Sepolia deploy preconditions check the chain id and the pinned runtime hash.",
    "No deployer key is an argument.",
    "Deploy, register, decide, and verify are not run by this check.",
    "This check does not send a transaction.",
  ]) {
    assert.equal(adr.includes(phrase), true, phrase);
  }
  assert.equal(source.includes("sendTransaction"), false);
  assert.equal(source.includes("privateKey"), false);
  const hash = compileProcessEvidence().runtimeCodeHash;
  assert.equal(hash, EXPECTED_RUNTIME_CODE_HASH);
  const ready = sepoliaDeployPreconditions({
    chainId: CONNECTED_NETWORK.chainId,
    runtimeCodeHash: hash,
    expectedRuntimeCodeHash: EXPECTED_RUNTIME_CODE_HASH,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.deployed, false);
  assert.deepEqual(ready.steps, { deploy: "not_run", register: "not_run", decide: "not_run", verify: "not_run" });
  const wrongChain = sepoliaDeployPreconditions({
    chainId: 1,
    runtimeCodeHash: hash,
    expectedRuntimeCodeHash: EXPECTED_RUNTIME_CODE_HASH,
  });
  assert.equal(wrongChain.ready, false);
  assert.equal(wrongChain.deployed, false);
  const wrongHash = sepoliaDeployPreconditions({
    chainId: CONNECTED_NETWORK.chainId,
    runtimeCodeHash: `0x${"11".repeat(32)}` as Hex,
    expectedRuntimeCodeHash: EXPECTED_RUNTIME_CODE_HASH,
  });
  assert.equal(wrongHash.ready, false);
});
