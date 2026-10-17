import { decodeAbiParameters, keccak256, stringToBytes, type Hex } from "viem";

export const REGISTERED_EVENT = "EvidenceRegistered(bytes32,bytes32,address)";
export const DECIDED_EVENT = "EvidenceDecided(bytes32,bool,address)";

export type VerificationReason =
  | "verified"
  | "wrong_chain"
  | "unlisted_contract"
  | "bytecode_mismatch"
  | "missing_registration"
  | "missing_decision"
  | "digest_mismatch"
  | "unconfirmed"
  | "rejected";

export type ChainLog = {
  address: string;
  topics: string[];
  data: Hex;
  blockNumber: number;
};

export type ChainReader = {
  getChainId(): Promise<number>;
  getBlockNumber(): Promise<number>;
  getCode(address: string): Promise<Hex>;
  getLogs(filter: { address: string; topic0: Hex; topic1: Hex; toBlock: number }): Promise<ChainLog[]>;
};

export type VerifyRequest = {
  chainId: number;
  contractAddress: string;
  allowlist: readonly string[];
  expectedRuntimeCodeHash: Hex;
  confirmations: number;
  commitmentId: Hex;
  digest: Hex;
};

export type VerifyResult = {
  verified: boolean;
  reason: VerificationReason;
  blockNumber: number;
};

const registeredTopic = keccak256(stringToBytes(REGISTERED_EVENT));
const decidedTopic = keccak256(stringToBytes(DECIDED_EVENT));

/** Read-only. A passing result is the only signal the app may label verified. */
export async function verifyAttestation(reader: ChainReader, request: VerifyRequest): Promise<VerifyResult> {
  const blockNumber = await reader.getBlockNumber();
  const chainId = await reader.getChainId();
  if (chainId !== request.chainId) return unverified("wrong_chain", blockNumber);
  const contract = request.contractAddress.toLowerCase();
  if (!request.allowlist.some((address) => address.toLowerCase() === contract)) {
    return unverified("unlisted_contract", blockNumber);
  }
  const code = await reader.getCode(request.contractAddress);
  if (code === "0x" || keccak256(code) !== request.expectedRuntimeCodeHash.toLowerCase()) {
    return unverified("bytecode_mismatch", blockNumber);
  }

  const filter = { address: request.contractAddress, topic1: request.commitmentId, toBlock: blockNumber };
  const registered = await reader.getLogs({ ...filter, topic0: registeredTopic });
  const registration = registered.find(
    (log) =>
      log.topics[0]?.toLowerCase() === registeredTopic.toLowerCase() &&
      log.topics[1]?.toLowerCase() === request.commitmentId.toLowerCase(),
  );
  if (!registration) return unverified("missing_registration", blockNumber);
  const [digest] = decodeAbiParameters([{ type: "bytes32" }, { type: "address" }], registration.data);
  if (digest.toLowerCase() !== request.digest.toLowerCase()) return unverified("digest_mismatch", blockNumber);

  const decided = await reader.getLogs({ ...filter, topic0: decidedTopic });
  const decision = decided.find(
    (log) =>
      log.topics[0]?.toLowerCase() === decidedTopic.toLowerCase() &&
      log.topics[1]?.toLowerCase() === request.commitmentId.toLowerCase(),
  );
  if (!decision) return unverified("missing_decision", blockNumber);
  const confirmedBlock = Math.max(registration.blockNumber, decision.blockNumber);
  if (blockNumber - confirmedBlock < request.confirmations) return unverified("unconfirmed", blockNumber);
  const [approved] = decodeAbiParameters([{ type: "bool" }, { type: "address" }], decision.data);
  if (!approved) return unverified("rejected", blockNumber);
  return { verified: true, reason: "verified", blockNumber };
}

function unverified(reason: VerificationReason, blockNumber: number): VerifyResult {
  return { verified: false, reason, blockNumber };
}
