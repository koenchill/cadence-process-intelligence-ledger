/** A reference only. The secret value is not an argument, and no secret store is connected. */
export const SECRET_USE = { policy: "secret-reference-v1" } as const;

const SECRET_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export type SecretReference = {
  id: string;
  expiresAtMs: number;
};

/** Equal to the expiry is expired. */
export function useSecret(reference: SecretReference, nowMs: number): { ok: true } | { ok: false; reason: "expired" } {
  if (!SECRET_ID.test(reference.id)) throw new TypeError("secret id is required");
  if (!Number.isInteger(reference.expiresAtMs) || reference.expiresAtMs < 0) {
    throw new TypeError("expiry must be a whole millisecond count");
  }
  if (!Number.isInteger(nowMs) || nowMs < 0) throw new TypeError("now must be a whole millisecond count");
  if (nowMs >= reference.expiresAtMs) return { ok: false, reason: "expired" };
  return { ok: true };
}
