import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, keccak256, stringToBytes, type Address, type Hex } from "viem";
import { compileProcessEvidence } from "../src/compile.ts";
import { DECIDED_EVENT, REGISTERED_EVENT, verifyAttestation, type ChainLog, type ChainReader } from "../src/verifier.ts";

const CONTRACT = "0x1111111111111111111111111111111111111111";
const PROPOSER = "0x2222222222222222222222222222222222222222" as Address;
const REVIEWER = "0x3333333333333333333333333333333333333333" as Address;
const ID = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as Hex;
const DIGEST = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as Hex;
const CODE = "0x1234" as Hex;
const CODE_HASH = keccak256(CODE);
const registeredTopic = keccak256(stringToBytes(REGISTERED_EVENT));
const decidedTopic = keccak256(stringToBytes(DECIDED_EVENT));

/** Pinned after compiling ProcessEvidence with solc 0.8.28, optimizer off, cancun, and LF source. */
export const EXPECTED_RUNTIME_CODE_HASH: Hex = "0x92af832ffe6b5e74d081e4cf7e4452ad9ff88250fff7570a0639087ce72cf0f1";

test("runtime bytecode hash stays pinned for solc 0.8.28", () => {
  assert.equal(compileProcessEvidence().runtimeCodeHash, EXPECTED_RUNTIME_CODE_HASH);
});

test("verifier rejects a chain, contract, code, digest, or confirmation mismatch", async () => {
  const request = {
    chainId: 31337,
    contractAddress: CONTRACT,
    allowlist: [CONTRACT],
    expectedRuntimeCodeHash: CODE_HASH,
    confirmations: 1,
    commitmentId: ID,
    digest: DIGEST,
    tenantOptedIn: true,
  };
  assert.equal((await verifyAttestation(fakeReader(), { ...request, chainId: 1 })).reason, "wrong_chain");
  assert.equal((await verifyAttestation(fakeReader(), { ...request, allowlist: [] })).reason, "unlisted_contract");
  assert.equal(
    (await verifyAttestation(fakeReader(), { ...request, expectedRuntimeCodeHash: `0x${"11".repeat(32)}` as Hex })).reason,
    "bytecode_mismatch",
  );
  assert.equal(
    (await verifyAttestation(fakeReader(), { ...request, digest: `0x${"dd".repeat(32)}` as Hex })).reason,
    "digest_mismatch",
  );
  assert.equal((await verifyAttestation(fakeReader(), { ...request, confirmations: 5 })).reason, "unconfirmed");
  assert.equal((await verifyAttestation(fakeReader({ approved: false }), request)).reason, "rejected");
  assert.equal((await verifyAttestation(fakeReader({ logs: false }), request)).reason, "missing_registration");
  assert.equal((await verifyAttestation(fakeReader(), request)).reason, "verified");
  let reads = 0;
  const closed: ChainReader = {
    async getChainId() {
      reads += 1;
      return 31337;
    },
    async getBlockNumber() {
      reads += 1;
      return 10;
    },
    async getCode() {
      reads += 1;
      return CODE;
    },
    async getLogs() {
      reads += 1;
      return [];
    },
  };
  assert.equal((await verifyAttestation(closed, { ...request, tenantOptedIn: false })).reason, "not_opted_in");
  assert.equal(reads, 0);
  assert.equal((await verifyAttestation(fakeReader({ replay: true }), request)).reason, "replayed_receipt");
  assert.equal(
    (await verifyAttestation(fakeReader({ sameReceipt: true }), request)).reason,
    "replayed_receipt",
  );
  assert.equal((await verifyAttestation(fakeReader(), { ...request, revokedSigners: [REVIEWER] })).reason, "revoked_signer");
});

function fakeReader(options: { approved?: boolean; logs?: boolean; replay?: boolean; sameReceipt?: boolean } = {}): ChainReader {
  const receipt = "0x4444444444444444444444444444444444444444444444444444444444444444" as Hex;
  return {
    async getChainId() {
      return 31337;
    },
    async getBlockNumber() {
      return 10;
    },
    async getCode() {
      return CODE;
    },
    async getLogs(filter) {
      if (options.logs === false) return [];
      if (filter.topic0 === registeredTopic) {
        return [entry(filter.topic0, encodeAbiParameters([{ type: "bytes32" }, { type: "address" }], [DIGEST, PROPOSER]), 8, options.sameReceipt ? receipt : undefined)];
      }
      const decision = entry(
        filter.topic0,
        encodeAbiParameters([{ type: "bool" }, { type: "address" }], [options.approved !== false, REVIEWER]),
        9,
        options.sameReceipt ? receipt : undefined,
      );
      return options.replay ? [decision, { ...decision, blockNumber: 10 }] : [decision];
    },
  };
}

function entry(topic0: Hex, data: Hex, blockNumber: number, transactionHash?: Hex): ChainLog {
  return { address: CONTRACT, topics: [topic0, ID], data, blockNumber, ...(transactionHash ? { transactionHash } : {}) };
}

void decidedTopic;
