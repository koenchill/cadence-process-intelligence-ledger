import { encodeAbiParameters, keccak256, stringToBytes, type Hex } from "viem";

/** keccak256 of the UTF-8 text, so an arbitrary id fits in bytes32. */
export function bytes32FromText(value: string): Hex {
  return keccak256(stringToBytes(value));
}

/** Matches ProcessEvidence.commitmentId: keccak256(abi.encode(workspaceId, scenarioId)). */
export function commitmentId(workspaceId: string, scenarioId: string): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }],
      [bytes32FromText(workspaceId), bytes32FromText(scenarioId)],
    ),
  );
}

export function digestToBytes32(digestHex: string): Hex {
  const normalized = digestHex.startsWith("0x") ? digestHex.toLowerCase() : `0x${digestHex.toLowerCase()}`;
  if (!/^0x[0-9a-f]{64}$/.test(normalized)) throw new TypeError("digest must be 32 bytes");
  return normalized as Hex;
}
