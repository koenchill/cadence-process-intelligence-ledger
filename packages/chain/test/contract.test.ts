import assert from "node:assert/strict";
import { test } from "node:test";
import ganache from "ganache";
import {
  createPublicClient,
  createWalletClient,
  custom,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { compileProcessEvidence } from "../src/compile.ts";
import { bytes32FromText, commitmentId, digestToBytes32 } from "../src/ids.ts";
import { verifyAttestation, type ChainReader } from "../src/verifier.ts";

const PROPOSER_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const REVIEWER_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const OUTSIDER_KEY = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";

test("ProcessEvidence registers one digest and the verifier reads it back", async () => {
  const provider = ganache.provider({
    chain: { chainId: 31337 },
    wallet: {
      accounts: [PROPOSER_KEY, REVIEWER_KEY, OUTSIDER_KEY].map((secretKey) => ({
        secretKey,
        balance: "0x21e19e0c9bab2400000",
      })),
    },
    logging: { quiet: true },
    miner: { instamine: "eager" },
  });
  try {
    const transport = custom(provider);
    const proposer = privateKeyToAccount(PROPOSER_KEY);
    const reviewer = privateKeyToAccount(REVIEWER_KEY);
    const outsider = privateKeyToAccount(OUTSIDER_KEY);
    // viem caches eth_blockNumber for the polling interval. A stale head hides a just-mined decision.
    const publicClient = createPublicClient({ chain: foundry, transport, cacheTime: 0 });
    const proposerWallet = createWalletClient({ account: proposer, chain: foundry, transport });
    const reviewerWallet = createWalletClient({ account: reviewer, chain: foundry, transport });
    const outsiderWallet = createWalletClient({ account: outsider, chain: foundry, transport });
    const compiled = compileProcessEvidence();
    const abi = compiled.abi as Abi;

    await assert.rejects(
      proposerWallet.deployContract({ abi, bytecode: compiled.bytecode, args: [proposer.address, proposer.address] }),
    );
    await assert.rejects(
      proposerWallet.deployContract({
        abi,
        bytecode: compiled.bytecode,
        args: ["0x0000000000000000000000000000000000000000", reviewer.address],
      }),
    );

    const deployment = await proposerWallet.deployContract({
      abi,
      bytecode: compiled.bytecode,
      args: [proposer.address, reviewer.address],
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: deployment });
    const address = receipt.contractAddress;
    if (!address) throw new Error("deployment missing contract address");

    const onChainId = await publicClient.readContract({
      address,
      abi,
      functionName: "commitmentId",
      args: [bytes32FromText("workspace-1"), bytes32FromText("scenario-1")],
    });
    const id = commitmentId("workspace-1", "scenario-1");
    assert.equal(onChainId, id);
    const digest = digestToBytes32("ab".repeat(32));

    await assert.rejects(
      outsiderWallet.writeContract({ address, abi, functionName: "register", args: [id, digest] }),
    );
    const registered = await proposerWallet.writeContract({ address, abi, functionName: "register", args: [id, digest] });
    await publicClient.waitForTransactionReceipt({ hash: registered });
    await assert.rejects(
      proposerWallet.writeContract({ address, abi, functionName: "register", args: [id, digest] }),
    );
    await assert.rejects(
      proposerWallet.writeContract({ address, abi, functionName: "decide", args: [id, true] }),
    );

    const reader = readerFor(publicClient);
    const base = {
      chainId: 31337,
      contractAddress: address,
      allowlist: [address],
      expectedRuntimeCodeHash: compiled.runtimeCodeHash,
      confirmations: 1,
      commitmentId: id,
      digest,
      tenantOptedIn: true,
    };
    assert.equal((await verifyAttestation(reader, base)).reason, "missing_decision");

    const decided = await reviewerWallet.writeContract({ address, abi, functionName: "decide", args: [id, true] });
    await publicClient.waitForTransactionReceipt({ hash: decided });
    await assert.rejects(
      reviewerWallet.writeContract({ address, abi, functionName: "decide", args: [id, false] }),
    );
    assert.equal((await verifyAttestation(reader, base)).reason, "unconfirmed");
    await provider.request({ method: "evm_mine", params: [{ blocks: 1 }] });
    const verified = await verifyAttestation(reader, base);
    assert.equal(verified.reason, "verified");
    assert.equal(verified.verified, true);
    assert.equal((await verifyAttestation(reader, { ...base, digest: digestToBytes32("cd".repeat(32)) })).reason, "digest_mismatch");
    assert.equal((await verifyAttestation(reader, { ...base, chainId: 1 })).reason, "wrong_chain");
    assert.equal((await verifyAttestation(reader, { ...base, allowlist: [] })).reason, "unlisted_contract");
    assert.equal(
      (await verifyAttestation(reader, { ...base, expectedRuntimeCodeHash: digestToBytes32("11".repeat(32)) })).reason,
      "bytecode_mismatch",
    );
  } finally {
    await provider.disconnect();
  }
});

function readerFor(publicClient: ReturnType<typeof createPublicClient>): ChainReader {
  return {
    async getChainId() {
      return publicClient.getChainId();
    },
    async getBlockNumber() {
      return Number(await publicClient.getBlockNumber());
    },
    async getCode(address: string) {
      return (await publicClient.getCode({ address: address as Address })) ?? "0x";
    },
    async getLogs(filter) {
      const logs = await publicClient.request({
        method: "eth_getLogs",
        params: [
          {
            address: filter.address as Address,
            fromBlock: "0x0",
            toBlock: `0x${filter.toBlock.toString(16)}`,
            topics: [filter.topic0, filter.topic1],
          },
        ],
      });
      return logs.map((log) => ({
        address: log.address,
        topics: [...log.topics],
        data: log.data,
        blockNumber: Number(log.blockNumber),
      }));
    },
  };
}
