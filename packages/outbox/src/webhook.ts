import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Signed notification. The destination is checked against an allowlist and is not fetched. */
export const WEBHOOK = {
  policy: "webhook-hmac-v1",
  maxSkewMs: 5 * 60 * 1000,
} as const;

export type WebhookKey = {
  id: string;
  secret: Buffer;
  status: "current" | "previous" | "retired";
};

export type WebhookSignature = {
  eventId: string;
  atMs: number;
  keyId: string;
  signature: string;
};

export type WebhookDenial = "replayed" | "expired" | "bad_signature" | "retired_key" | "unknown_key" | "destination";

const EVENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export function signWebhook(input: { eventId: string; atMs: number; body: string; key: WebhookKey }): WebhookSignature {
  checkEvent(input.eventId);
  checkClock(input.atMs, "at");
  checkKey(input.key);
  if (input.key.status === "retired") throw new TypeError("retired key cannot sign");
  return {
    eventId: input.eventId,
    atMs: input.atMs,
    keyId: input.key.id,
    signature: mac(input.key.secret, payload(input.eventId, input.atMs, input.body)),
  };
}

/** A seen event id is a replay. A lost delivery is not seen, so the same event id can be checked again. */
export function verifyWebhook(input: {
  eventId: string;
  atMs: number;
  nowMs: number;
  body: string;
  keyId: string;
  signature: string;
  keys: readonly WebhookKey[];
  seenEventIds: readonly string[];
  destination: string;
  allowlist: readonly string[];
}): { ok: true } | { ok: false; reason: WebhookDenial } {
  checkEvent(input.eventId);
  checkClock(input.atMs, "at");
  checkClock(input.nowMs, "now");
  if (!input.allowlist.includes(input.destination)) return { ok: false, reason: "destination" };
  if (input.seenEventIds.includes(input.eventId)) return { ok: false, reason: "replayed" };
  if (Math.abs(input.nowMs - input.atMs) > WEBHOOK.maxSkewMs) return { ok: false, reason: "expired" };
  const key = input.keys.find((item) => item.id === input.keyId);
  if (key === undefined) return { ok: false, reason: "unknown_key" };
  checkKey(key);
  if (key.status === "retired") return { ok: false, reason: "retired_key" };
  const expected = mac(key.secret, payload(input.eventId, input.atMs, input.body));
  if (!sameHex(expected, input.signature)) return { ok: false, reason: "bad_signature" };
  return { ok: true };
}

function payload(eventId: string, atMs: number, body: string): string {
  const bodyHash = createHash("sha256").update(body, "utf8").digest("hex");
  return `${eventId}\u001f${atMs}\u001f${bodyHash}`;
}

function mac(secret: Buffer, message: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("hex");
}

function sameHex(expected: string, actual: string): boolean {
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(actual, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function checkEvent(eventId: string): void {
  if (!EVENT_ID.test(eventId)) throw new TypeError("event id is required");
}

function checkClock(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) throw new TypeError(`${label} must be a whole millisecond count`);
}

function checkKey(key: WebhookKey): void {
  if (key.id.trim() === "") throw new TypeError("key id is required");
  if (key.secret.length !== 32) throw new TypeError("webhook key must be 32 bytes");
}
