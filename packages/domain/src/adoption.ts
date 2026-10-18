import { createHash } from "node:crypto";

/** SHA-256 of `seed` + unit separator + case id. First 8 bytes, big-endian, divided by 2^64. */
export const ADOPTION_HASH = "sha256-uint64-v1";

export const PRIMARY_SEED = "primary";
export const SENSITIVITY_SEED = "sensitivity";

export function adoptionUnit(caseId: string, seed: string): number {
  const digest = createHash("sha256").update(`${seed}\u001f${caseId}`).digest();
  const value = digest.readBigUInt64BE(0);
  return Number(value) / 2 ** 64;
}

export function caseAdopted(caseId: string, adoption: number, seed: string): boolean {
  return adoptionUnit(caseId, seed) < adoption;
}
