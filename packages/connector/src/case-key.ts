import { createHash } from "node:crypto";

/** SHA-256 of the tenant key, a unit separator, and the raw case key. The key is not stored. */
export const CASE_KEY_HASH = "sha256-case-key-v1";

export function hashCaseKey(key: Buffer, rawCaseKey: string): string {
  if (key.length !== 32) throw new TypeError("case key must be 32 bytes");
  if (rawCaseKey.trim() === "") throw new TypeError("case key is required");
  return createHash("sha256").update(key).update("\u001f").update(rawCaseKey).digest("hex");
}
