import type { DatabaseSync } from "node:sqlite";

export type AttestationCheck = {
  commitmentId: string;
  chainId: number;
  contractAddress: string;
  blockNumber: number;
  result: "verified" | "unverified";
  reason: string;
  checkedAt: string;
};

export function recordAttestationCheck(db: DatabaseSync, check: AttestationCheck): void {
  db.prepare(
    `INSERT INTO attestation_checks (
      commitment_id, chain_id, contract_address, block_number, result, reason, checked_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    check.commitmentId,
    check.chainId,
    check.contractAddress,
    check.blockNumber,
    check.result,
    check.reason,
    check.checkedAt,
  );
}

export function listAttestationChecks(db: DatabaseSync, commitmentId: string): AttestationCheck[] {
  const rows = db
    .prepare(
      `SELECT commitment_id, chain_id, contract_address, block_number, result, reason, checked_at
       FROM attestation_checks WHERE commitment_id = ? ORDER BY id`,
    )
    .all(commitmentId) as {
    commitment_id: string;
    chain_id: number;
    contract_address: string;
    block_number: number;
    result: "verified" | "unverified";
    reason: string;
    checked_at: string;
  }[];
  return rows.map((row) => ({
    commitmentId: row.commitment_id,
    chainId: row.chain_id,
    contractAddress: row.contract_address,
    blockNumber: row.block_number,
    result: row.result,
    reason: row.reason,
    checkedAt: row.checked_at,
  }));
}
