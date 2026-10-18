import { createHash } from "node:crypto";
import { hashCaseKey } from "./case-key.ts";

export type CaseKeyVersion = {
  id: string;
  secret: Buffer;
  status: "current" | "retired";
};

const KEY_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** The previous hashes are copied through. They are not recomputed. */
export function rotateCaseKey(input: {
  previous: CaseKeyVersion;
  next: CaseKeyVersion;
  rawCaseKeys: readonly string[];
  previousHashes: readonly string[];
}): {
  previousHashes: string[];
  nextHashes: string[];
  datasetVersion: string;
  retiredKeyId: string;
} {
  checkKey(input.previous);
  checkKey(input.next);
  if (input.next.status !== "current") throw new TypeError("the next key must be current");
  if (input.previous.id === input.next.id || input.previous.secret.equals(input.next.secret)) {
    throw new TypeError("rotation starts a new key");
  }
  const nextHashes = input.rawCaseKeys.map((raw) => hashCaseKey(input.next.secret, raw));
  const version = createHash("sha256");
  version.update(input.next.id);
  for (const hash of nextHashes) version.update("\u001f").update(hash);
  return {
    previousHashes: [...input.previousHashes],
    nextHashes,
    datasetVersion: version.digest("hex"),
    retiredKeyId: input.previous.id,
  };
}

export function hashCurrentCaseKey(key: CaseKeyVersion, rawCaseKey: string): string {
  checkKey(key);
  if (key.status !== "current") throw new TypeError("retired case key cannot hash");
  return hashCaseKey(key.secret, rawCaseKey);
}

function checkKey(key: CaseKeyVersion): void {
  if (!KEY_ID.test(key.id)) throw new TypeError("key id is required");
  if (key.secret.length !== 32) throw new TypeError("case key must be 32 bytes");
}
