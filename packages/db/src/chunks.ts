import { createHash } from "node:crypto";
import type { NormalizedEvent } from "@cadence/domain";

export class EventTooLargeError extends Error {
  constructor() {
    super("a single event exceeds the chunk size");
    this.name = "EventTooLargeError";
  }
}

/** Stable field order so the same events always produce the same digest and chunks. */
export function encodeEvent(event: NormalizedEvent): string {
  const record: Record<string, string> = {
    caseId: event.caseId,
    activity: event.activity,
    startedAt: event.startedAt,
    completedAt: event.completedAt,
    caseStatus: event.caseStatus,
  };
  if (event.resource !== undefined) record.resource = event.resource;
  return JSON.stringify(record);
}

export function datasetDigest(events: readonly NormalizedEvent[]): string {
  const body = `[${events.map((event) => encodeEvent(event)).join(",")}]`;
  return createHash("sha256").update(body).digest("hex");
}

export function chunkEvents(events: readonly NormalizedEvent[], maxBytes: number): string[] {
  const chunks: string[] = [];
  let batch: string[] = [];
  const flush = (): void => {
    if (batch.length === 0) return;
    chunks.push(`[${batch.join(",")}]`);
    batch = [];
  };
  for (const event of events) {
    const encoded = encodeEvent(event);
    if (encoded.length + 2 > maxBytes) throw new EventTooLargeError();
    const nextLength = batch.length === 0 ? encoded.length + 2 : currentLength(batch) + 1 + encoded.length;
    if (batch.length > 0 && nextLength > maxBytes) flush();
    batch.push(encoded);
  }
  flush();
  return chunks;
}

function currentLength(batch: readonly string[]): number {
  return 2 + batch.reduce((sum, item) => sum + item.length, 0) + Math.max(0, batch.length - 1);
}

export function readChunk(eventsJson: string): NormalizedEvent[] {
  const parsed: unknown = JSON.parse(eventsJson);
  if (!Array.isArray(parsed)) throw new Error("event chunk is not an array");
  return parsed.map((item) => {
    if (!isEvent(item)) throw new Error("event chunk contains an invalid event");
    return item;
  });
}

function isEvent(value: unknown): value is NormalizedEvent {
  if (typeof value !== "object" || value === null) return false;
  const event = value as Record<string, unknown>;
  return (
    typeof event.caseId === "string" &&
    typeof event.activity === "string" &&
    typeof event.startedAt === "string" &&
    typeof event.completedAt === "string" &&
    (event.caseStatus === "open" || event.caseStatus === "closed") &&
    (event.resource === undefined || typeof event.resource === "string")
  );
}
