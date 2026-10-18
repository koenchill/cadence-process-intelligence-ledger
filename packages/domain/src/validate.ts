import { parseInstant } from "./time.ts";
import { ENGINE_VERSION, REJECTION_REASONS } from "./types.ts";
import type {
  ImportWindow,
  NormalizedEvent,
  RawEvent,
  RejectionCounts,
  RejectionReason,
  ValidatedImport,
} from "./types.ts";

export class InvalidWindowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidWindowError";
  }
}

export function emptyRejections(): RejectionCounts {
  return Object.fromEntries(REJECTION_REASONS.map((reason) => [reason, 0])) as RejectionCounts;
}

export function validateImport(events: readonly RawEvent[], window: ImportWindow): ValidatedImport {
  const windowStart = parseInstant(window.windowStart);
  const windowEnd = parseInstant(window.windowEnd);
  if (windowStart === null || windowEnd === null) {
    throw new InvalidWindowError("window bounds need an explicit timezone");
  }
  if (windowEnd < windowStart) throw new InvalidWindowError("window end is before window start");

  const rejections = emptyRejections();
  const accepted: NormalizedEvent[] = [];
  const seen = new Set<string>();

  for (const event of events) {
    const reason = rejectEvent(event, windowStart, windowEnd, seen);
    if (reason) {
      rejections[reason] += 1;
      continue;
    }
    const startedAt = parseInstant(event.startedAt);
    const completedAt = parseInstant(event.completedAt);
    if (startedAt === null || completedAt === null) {
      rejections.malformed_date += 1;
      continue;
    }
    const normalized: NormalizedEvent = {
      caseId: event.caseId.trim(),
      activity: event.activity.trim(),
      startedAt: new Date(startedAt).toISOString(),
      completedAt: new Date(completedAt).toISOString(),
      caseStatus: event.caseStatus ?? "closed",
    };
    if (event.resource?.trim()) normalized.resource = event.resource.trim();
    accepted.push(normalized);
  }

  const consistent = dropInconsistentCases(accepted, rejections);
  const rejectedCount = REJECTION_REASONS.reduce((sum, reason) => sum + rejections[reason], 0);
  return {
    engineVersion: ENGINE_VERSION,
    windowStart: new Date(windowStart).toISOString(),
    windowEnd: new Date(windowEnd).toISOString(),
    events: consistent,
    rejections,
    rejectedCount,
  };
}

function rejectEvent(
  event: RawEvent,
  windowStart: number,
  windowEnd: number,
  seen: Set<string>,
): RejectionReason | null {
  if (event.caseId.trim() === "" || event.activity.trim() === "") return "missing_identifier";
  if (event.caseStatus !== undefined && event.caseStatus !== "open" && event.caseStatus !== "closed") {
    return "invalid_case_status";
  }
  if (!hasZone(event.startedAt) || !hasZone(event.completedAt)) return "missing_timezone";
  const startedAt = parseInstant(event.startedAt);
  const completedAt = parseInstant(event.completedAt);
  if (startedAt === null || completedAt === null) return "malformed_date";
  if (completedAt < startedAt) return "invalid_interval";
  if (startedAt < windowStart || completedAt > windowEnd) return "outside_window";
  const key = [
    event.caseId.trim(),
    event.activity.trim(),
    new Date(startedAt).toISOString(),
    new Date(completedAt).toISOString(),
    event.resource?.trim() ?? "",
    event.caseStatus ?? "closed",
  ].join("\u001f");
  if (seen.has(key)) return "duplicate";
  seen.add(key);
  return null;
}

function hasZone(value: string): boolean {
  return /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && value.includes("T");
}

function dropInconsistentCases(events: NormalizedEvent[], rejections: RejectionCounts): NormalizedEvent[] {
  const statuses = new Map<string, Set<NormalizedEvent["caseStatus"]>>();
  for (const event of events) {
    const set = statuses.get(event.caseId) ?? new Set();
    set.add(event.caseStatus);
    statuses.set(event.caseId, set);
  }
  const inconsistent = new Set(
    [...statuses.entries()].filter(([, set]) => set.size > 1).map(([caseId]) => caseId),
  );
  if (inconsistent.size === 0) return events;
  const kept: NormalizedEvent[] = [];
  for (const event of events) {
    if (inconsistent.has(event.caseId)) rejections.inconsistent_case_status += 1;
    else kept.push(event);
  }
  return kept;
}
