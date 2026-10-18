import { LEASE_MS } from "./hosting.ts";

/** Pilot upload ceiling. Not a measured worker benchmark. */
export const JOB_MEMORY_CAP_BYTES = 2 * 1024 * 1024;

/** Pilot chunk ceiling. Not a measured worker benchmark. */
export const JOB_CHUNK_CAP_BYTES = 256 * 1024;

/** A job that reaches the lease age is stopped. The check does not kill a process. */
export const RUNAWAY_MS = LEASE_MS;

export function admitJob(input: { bytes: number; elapsedMs: number; chunkBytes?: number }):
  | { ok: true }
  | { ok: false; reason: "memory_cap" | "chunk_cap" | "runaway" } {
  if (!Number.isInteger(input.bytes) || input.bytes < 0) throw new TypeError("bytes must be a whole number");
  if (!Number.isInteger(input.elapsedMs) || input.elapsedMs < 0) throw new TypeError("elapsed must be a whole number");
  if (input.bytes > JOB_MEMORY_CAP_BYTES) return { ok: false, reason: "memory_cap" };
  if (input.chunkBytes !== undefined) {
    if (!Number.isInteger(input.chunkBytes) || input.chunkBytes < 0) throw new TypeError("chunk bytes must be a whole number");
    if (input.chunkBytes > JOB_CHUNK_CAP_BYTES) return { ok: false, reason: "chunk_cap" };
  }
  if (input.elapsedMs >= RUNAWAY_MS) return { ok: false, reason: "runaway" };
  return { ok: true };
}
