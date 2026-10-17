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
  | "rejected"
  | "replayed_receipt"
  | "revoked_signer"
  | "not_opted_in";

export type ChainLog = {
  address: string;
  topics: string[];
  data: Hex;
  blockNumber: number;
  transactionHash?: Hex;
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
  /** Public digests are permanent. Verification does not run unless the tenant opted in. */
  tenantOptedIn: boolean;
  revokedSigners?: readonly string[];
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
  if (request.tenantOptedIn !== true) return unverified("not_opted_in", 0);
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
  const registered = (await reader.getLogs({ ...filter, topic0: registeredTopic })).filter((log) => sameCommitment(log, registeredTopic, request.commitmentId));
  if (registered.length === 0) return unverified("missing_registration", blockNumber);
  if (registered.length > 1) return unverified("replayed_receipt", blockNumber);
  const registration = registered[0];
  if (!registration) return unverified("missing_registration", blockNumber);
  const [digest] = decodeAbiParameters([{ type: "bytes32" }, { type: "address" }], registration.data);
  if (digest.toLowerCase() !== request.digest.toLowerCase()) return unverified("digest_mismatch", blockNumber);

  const decided = (await reader.getLogs({ ...filter, topic0: decidedTopic })).filter((log) => sameCommitment(log, decidedTopic, request.commitmentId));
  if (decided.length === 0) return unverified("missing_decision", blockNumber);
  if (decided.length > 1) return unverified("replayed_receipt", blockNumber);
  const decision = decided[0];
  if (!decision) return unverified("missing_decision", blockNumber);
  if (
    registration.transactionHash !== undefined &&
    decision.transactionHash !== undefined &&
    registration.transactionHash.toLowerCase() === decision.transactionHash.toLowerCase()
  ) {
    return unverified("replayed_receipt", blockNumber);
  }
  const confirmedBlock = Math.max(registration.blockNumber, decision.blockNumber);
  if (blockNumber - confirmedBlock < request.confirmations) return unverified("unconfirmed", blockNumber);
  const [approved, reviewer] = decodeAbiParameters([{ type: "bool" }, { type: "address" }], decision.data);
  const revoked = (request.revokedSigners ?? []).some((signer) => signer.toLowerCase() === reviewer.toLowerCase());
  if (revoked) return unverified("revoked_signer", blockNumber);
  if (!approved) return unverified("rejected", blockNumber);
  return { verified: true, reason: "verified", blockNumber };
}

function sameCommitment(log: ChainLog, topic0: Hex, commitmentId: Hex): boolean {
  return log.topics[0]?.toLowerCase() === topic0.toLowerCase() && log.topics[1]?.toLowerCase() === commitmentId.toLowerCase();
}

function unverified(reason: VerificationReason, blockNumber: number): VerifyResult {
  return { verified: false, reason, blockNumber };
}
