import { verifyMessage, type Address, type Hex } from "viem";

/** A signed challenge plus tenant-admin approval. Possession of an address is not a role. */
export const WALLET_BINDING = { policy: "wallet-challenge-v1" } as const;

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export type WalletProposal = {
  tenantId: string;
  subject: string;
  nonce: string;
  address: Address;
  challenge: string;
};

export function walletChallenge(input: { tenantId: string; subject: string; nonce: string }): string {
  if (!ID.test(input.tenantId) || !ID.test(input.subject) || !ID.test(input.nonce)) {
    throw new TypeError("tenant, subject, and nonce are required");
  }
  return `${WALLET_BINDING.policy}\u001f${input.tenantId}\u001f${input.subject}\u001f${input.nonce}`;
}

export async function proposeWalletBinding(input: {
  tenantId: string;
  subject: string;
  nonce: string;
  address: Address;
  signature: Hex;
}): Promise<{ ok: true; proposal: WalletProposal } | { ok: false; reason: "bad_signature" }> {
  const challenge = walletChallenge(input);
  let valid = false;
  try {
    valid = await verifyMessage({ address: input.address, message: challenge, signature: input.signature });
  } catch {
    return { ok: false, reason: "bad_signature" };
  }
  if (!valid) return { ok: false, reason: "bad_signature" };
  return {
    ok: true,
    proposal: { tenantId: input.tenantId, subject: input.subject, nonce: input.nonce, address: input.address, challenge },
  };
}

/** The caller reports whether the approver holds tenant-admin membership. An address is not consulted. */
export function approveWalletBinding(input: {
  proposal: WalletProposal;
  approverCanManageMembers: boolean;
  seenNonces: readonly string[];
}): { ok: true; binding: WalletProposal } | { ok: false; reason: "missing_role" | "replayed" } {
  const nonceKey = `${input.proposal.tenantId}\u001f${input.proposal.subject}\u001f${input.proposal.nonce}`;
  if (input.seenNonces.includes(nonceKey)) return { ok: false, reason: "replayed" };
  if (!input.approverCanManageMembers) return { ok: false, reason: "missing_role" };
  return { ok: true, binding: input.proposal };
}

/** Wallet possession grants no application role. */
export function rolesFromWallet(): readonly [] {
  return [];
}

/** The contract roles are immutable, so offboarding records a migration task and sends no transaction. */
export function signerMigration(input: { bound: boolean; disabled: boolean }):
  | { access: "revoked"; task: "signer_migration" }
  | { access: "unchanged"; task: null } {
  if (input.bound && input.disabled) return { access: "revoked", task: "signer_migration" };
  return { access: "unchanged", task: null };
}
