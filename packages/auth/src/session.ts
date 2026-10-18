/** Server sessions are short. Membership is rechecked on each request, so expiry is not the deprovision control. */
export const SESSION_TTL_MS = 15 * 60 * 1000;

/** Access must end no later than this after a disable event. The check itself does not wait. */
export const DEPROVISION_DEADLINE_MS = 5 * 60 * 1000;

export function sessionExpiryMs(nowMs: number, tokenExpiresAtSec: number): number {
  if (!Number.isInteger(nowMs) || nowMs < 0) throw new TypeError("now must be a whole millisecond count");
  return Math.min(nowMs + SESSION_TTL_MS, tokenExpiresAtSec * 1000);
}

export function membershipActive(disabledAtMs: number | null, nowMs: number): boolean {
  return disabledAtMs === null || nowMs < disabledAtMs;
}

export function sessionOpen(expiresAtMs: number, nowMs: number): boolean {
  return nowMs < expiresAtMs;
}
