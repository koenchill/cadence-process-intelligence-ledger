export const SOURCE_SYSTEM = "servicenow-request";
export const MAPPING_VERSION = "servicenow-request-v1";
export const SCHEMA_VERSION = "servicenow-request/1";

export type Lifecycle = "start" | "complete";

export type Mapping = {
  version: string;
  sourceSystem: typeof SOURCE_SYSTEM;
  schemaVersion: string;
  expectedFields: readonly string[];
  renames: readonly { from: string; to: string }[];
  states: Readonly<Record<string, { activity: string; lifecycle: Lifecycle }>>;
};

/** Read-only ServiceNow request mapping. No instance is addressed by this object. */
export const SERVICENOW_REQUEST_V1: Mapping = {
  version: MAPPING_VERSION,
  sourceSystem: SOURCE_SYSTEM,
  schemaVersion: SCHEMA_VERSION,
  expectedFields: ["sys_id", "sys_mod_count", "number", "state", "sys_updated_on"],
  renames: [],
  states: {
    "Work in Progress": { activity: "Fulfill", lifecycle: "start" },
    "Closed Complete": { activity: "Fulfill", lifecycle: "complete" },
  },
};

export const MAX_CONNECTOR_ATTEMPTS = 5;

/** Bounded retry. Attempt 1 is the first retry after a failure. Past the budget, the caller dead-letters the run. */
export function retryDelayMs(attempt: number, nowMs: number): number {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > MAX_CONNECTOR_ATTEMPTS) {
    throw new TypeError("attempt is outside the retry budget");
  }
  if (!Number.isInteger(nowMs) || nowMs < 0) throw new TypeError("clock must be a non-negative integer");
  const base = Math.min(1_000 * 2 ** (attempt - 1), 30_000);
  return base + (nowMs % 1_000);
}

export function readFloor(cursor: string | null, overlapMs: number, windowStart: string): string {
  if (!Number.isInteger(overlapMs) || overlapMs < 0) throw new TypeError("overlap must be a non-negative integer");
  const startMs = instant(windowStart, "window start");
  if (cursor === null) return new Date(startMs).toISOString();
  const cursorMs = instant(cursor, "cursor");
  return new Date(Math.max(startMs, cursorMs - overlapMs)).toISOString();
}

function instant(value: string, label: string): number {
  if (!value.includes("T") || !/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new TypeError(`${label} needs an explicit timezone`);
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) throw new TypeError(`${label} needs an explicit timezone`);
  return parsed;
}
