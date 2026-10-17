import { createHash } from "node:crypto";
import type { NormalizedEvent } from "@cadence/domain";
import { hashCaseKey } from "./case-key.ts";
import { readFloor, type Lifecycle, type Mapping } from "./mapping.ts";

export type StateChange = {
  sourceEventId: string;
  sourceVersion: number;
  rawCaseKey: string;
  state: string;
  occurredAt: string;
  fields: Readonly<Record<string, unknown>>;
};

export type PriorEvent = {
  sourceEventId: string;
  sourceVersion: number;
  caseKey: string;
  activity: string;
  lifecycle: Lifecycle;
  occurredAt: string;
};

export type CanonicalEvent = {
  sourceEventId: string;
  sourceVersion: number;
  caseKey: string;
  activity: string;
  lifecycle: Lifecycle;
  occurredAt: string;
  receivedAt: string;
  caseStatus: "open" | "closed";
  schemaVersion: string;
  mappingVersion: string;
};

export type DriftKind = "new_field" | "removed_field" | "renamed_field" | "unmapped_state";

export type DriftAlert = { kind: DriftKind; detail: string };

export type QuarantineItem = { sourceEventId: string; reason: "unmapped_state" | "missing_start" };

export type IngestResult = {
  accepted: number;
  excluded: number;
  duplicate: number;
  correction: number;
  events: CanonicalEvent[];
  intervals: NormalizedEvent[];
  quarantine: QuarantineItem[];
  drift: DriftAlert[];
  cursorPosition: string | null;
  readFloor: string;
  inputDigest: string;
};

type Classified = {
  change: StateChange;
  caseKey: string;
  count: "accepted" | "correction";
  mapped: { activity: string; lifecycle: Lifecycle } | null;
};

export function ingestChanges(input: {
  mapping: Mapping;
  key: Buffer;
  windowStart: string;
  windowEnd: string;
  receivedAt: string;
  overlapMs: number;
  cursor: string | null;
  changes: readonly StateChange[];
  prior: readonly PriorEvent[];
}): IngestResult {
  if (input.receivedAt.trim() === "") throw new TypeError("received at is required");
  const floor = readFloor(input.cursor, input.overlapMs, input.windowStart);
  const floorMs = Date.parse(floor);
  const windowEndMs = Date.parse(input.windowEnd);
  if (Number.isNaN(windowEndMs) || windowEndMs < floorMs) throw new TypeError("window end is before the read floor");
  const inWindow = input.changes.filter((change) => {
    const occurred = Date.parse(change.occurredAt);
    return !Number.isNaN(occurred) && occurred >= floorMs && occurred <= windowEndMs;
  });
  const drift = fieldDrift(input.mapping, inWindow);
  const priorVersion = new Map<string, number>();
  for (const event of input.prior) {
    priorVersion.set(event.sourceEventId, Math.max(priorVersion.get(event.sourceEventId) ?? 0, event.sourceVersion));
  }
  const seenVersion = new Map(priorVersion);
  let duplicate = 0;
  const fresh: Classified[] = [];
  for (const change of [...inWindow].sort(byIdentity)) {
    requireChange(change);
    const previous = seenVersion.get(change.sourceEventId);
    if (previous !== undefined && change.sourceVersion <= previous) {
      duplicate += 1;
      continue;
    }
    const mapped = input.mapping.states[change.state] ?? null;
    if (mapped === null) drift.push({ kind: "unmapped_state", detail: change.state });
    fresh.push({
      change,
      caseKey: hashCaseKey(input.key, change.rawCaseKey),
      count: previous === undefined ? "accepted" : "correction",
      mapped,
    });
    seenVersion.set(change.sourceEventId, change.sourceVersion);
  }
  const unmappedCases = new Set<string>();
  for (const item of fresh) {
    if (item.mapped === null) unmappedCases.add(item.caseKey);
  }
  const quarantinedCases = new Set<string>(unmappedCases);
  for (const caseKey of casesMissingStart(fresh, input.prior, unmappedCases)) quarantinedCases.add(caseKey);

  let accepted = 0;
  let correction = 0;
  let excluded = 0;
  const quarantine: QuarantineItem[] = [];
  const events: CanonicalEvent[] = [];
  const kept: Classified[] = [];
  for (const item of fresh) {
    if (quarantinedCases.has(item.caseKey)) {
      excluded += 1;
      quarantine.push({
        sourceEventId: item.change.sourceEventId,
        reason: unmappedCases.has(item.caseKey) ? "unmapped_state" : "missing_start",
      });
      continue;
    }
    if (item.mapped === null) continue;
    if (item.count === "accepted") accepted += 1;
    else correction += 1;
    kept.push(item);
    events.push({
      sourceEventId: item.change.sourceEventId,
      sourceVersion: item.change.sourceVersion,
      caseKey: item.caseKey,
      activity: item.mapped.activity,
      lifecycle: item.mapped.lifecycle,
      occurredAt: new Date(Date.parse(item.change.occurredAt)).toISOString(),
      receivedAt: input.receivedAt,
      caseStatus: "closed",
      schemaVersion: input.mapping.schemaVersion,
      mappingVersion: input.mapping.version,
    });
  }
  const intervals = buildIntervals(kept, input.prior, input.windowEnd);
  const openCases = new Set(intervals.filter((interval) => interval.caseStatus === "open").map((interval) => interval.caseId));
  for (const event of events) {
    if (openCases.has(event.caseKey)) event.caseStatus = "open";
  }
  const cursorPosition =
    inWindow.length === 0
      ? null
      : new Date(Math.max(...inWindow.map((change) => Date.parse(change.occurredAt)))).toISOString();
  return {
    accepted,
    excluded,
    duplicate,
    correction,
    events,
    intervals,
    quarantine,
    drift: uniqueDrift(drift),
    cursorPosition,
    readFloor: floor,
    inputDigest: digestEvents(events),
  };
}

export function decidePublication(input: { signed: boolean; driftCount: number }): { publish: true } | { publish: false; reason: "unsigned" | "drift" } {
  if (!input.signed) return { publish: false, reason: "unsigned" };
  if (input.driftCount > 0) return { publish: false, reason: "drift" };
  return { publish: true };
}

function casesMissingStart(fresh: readonly Classified[], prior: readonly PriorEvent[], already: ReadonlySet<string>): string[] {
  const byCase = new Map<string, Classified[]>();
  for (const item of fresh) {
    if (item.mapped === null || already.has(item.caseKey)) continue;
    const list = byCase.get(item.caseKey) ?? [];
    list.push(item);
    byCase.set(item.caseKey, list);
  }
  const missing: string[] = [];
  for (const [caseKey, items] of byCase) {
    const open = priorOpen(prior, caseKey);
    for (const item of [...items].sort((left, right) => Date.parse(left.change.occurredAt) - Date.parse(right.change.occurredAt))) {
      const mapped = item.mapped;
      if (mapped === null) continue;
      const key = mapped.activity;
      if (mapped.lifecycle === "start") open.set(key, (open.get(key) ?? 0) + 1);
      else if ((open.get(key) ?? 0) === 0) missing.push(caseKey);
      else open.set(key, (open.get(key) ?? 0) - 1);
    }
  }
  return missing;
}

function buildIntervals(kept: readonly Classified[], prior: readonly PriorEvent[], windowEnd: string): NormalizedEvent[] {
  const byCase = new Map<string, Classified[]>();
  for (const item of kept) {
    const list = byCase.get(item.caseKey) ?? [];
    list.push(item);
    byCase.set(item.caseKey, list);
  }
  const intervals: NormalizedEvent[] = [];
  for (const [caseKey, items] of byCase) {
    const pending = new Map<string, string[]>();
    const history = prior
      .filter((event) => event.caseKey === caseKey)
      .sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
    for (const event of history) {
      if (event.lifecycle === "start") {
        const stack = pending.get(event.activity) ?? [];
        stack.push(event.occurredAt);
        pending.set(event.activity, stack);
      } else {
        pending.get(event.activity)?.shift();
      }
    }
    const built: NormalizedEvent[] = [];
    let open = [...pending.values()].some((stack) => stack.length > 0);
    for (const item of [...items].sort((left, right) => Date.parse(left.change.occurredAt) - Date.parse(right.change.occurredAt))) {
      const mapped = item.mapped;
      if (mapped === null) continue;
      if (mapped.lifecycle === "start") {
        const stack = pending.get(mapped.activity) ?? [];
        stack.push(item.change.occurredAt);
        pending.set(mapped.activity, stack);
        open = true;
        continue;
      }
      const startedAt = pending.get(mapped.activity)?.shift();
      if (startedAt === undefined) continue;
      built.push({
        caseId: caseKey,
        activity: mapped.activity,
        startedAt: new Date(Date.parse(startedAt)).toISOString(),
        completedAt: new Date(Date.parse(item.change.occurredAt)).toISOString(),
        caseStatus: "closed",
      });
      open = [...pending.values()].some((stack) => stack.length > 0);
    }
    if (open) {
      for (const [activity, stack] of pending) {
        for (const startedAt of stack) {
          built.push({
            caseId: caseKey,
            activity,
            startedAt: new Date(Date.parse(startedAt)).toISOString(),
            completedAt: new Date(Date.parse(windowEnd)).toISOString(),
            caseStatus: "open",
          });
        }
      }
      for (const interval of built) interval.caseStatus = "open";
    }
    intervals.push(...built);
  }
  return intervals;
}

function priorOpen(prior: readonly PriorEvent[], caseKey: string): Map<string, number> {
  const open = new Map<string, number>();
  const history = prior
    .filter((event) => event.caseKey === caseKey)
    .sort((left, right) => Date.parse(left.occurredAt) - Date.parse(right.occurredAt));
  for (const event of history) {
    const count = open.get(event.activity) ?? 0;
    if (event.lifecycle === "start") open.set(event.activity, count + 1);
    else open.set(event.activity, Math.max(0, count - 1));
  }
  return open;
}

function fieldDrift(mapping: Mapping, changes: readonly StateChange[]): DriftAlert[] {
  const alerts: DriftAlert[] = [];
  for (const change of changes) {
    const expected = new Set(mapping.expectedFields);
    const observed = new Set(Object.keys(change.fields));
    for (const rename of mapping.renames) {
      if (observed.has(rename.to) && !observed.has(rename.from)) {
        alerts.push({ kind: "renamed_field", detail: `${rename.from}\u2192${rename.to}` });
        observed.delete(rename.to);
        expected.delete(rename.from);
      }
    }
    for (const name of observed) {
      if (!expected.has(name)) alerts.push({ kind: "new_field", detail: name });
    }
    for (const name of expected) {
      if (!observed.has(name)) alerts.push({ kind: "removed_field", detail: name });
    }
  }
  return alerts;
}

function uniqueDrift(alerts: readonly DriftAlert[]): DriftAlert[] {
  const seen = new Set<string>();
  const unique: DriftAlert[] = [];
  for (const alert of alerts) {
    const key = `${alert.kind}\u001f${alert.detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(alert);
  }
  return unique.sort((left, right) => left.kind.localeCompare(right.kind) || left.detail.localeCompare(right.detail));
}

function digestEvents(events: readonly CanonicalEvent[]): string {
  const lines = [...events]
    .sort((left, right) => left.sourceEventId.localeCompare(right.sourceEventId) || left.sourceVersion - right.sourceVersion)
    .map((event) =>
      [event.sourceEventId, String(event.sourceVersion), event.caseKey, event.activity, event.lifecycle, event.occurredAt, event.caseStatus].join(
        "\u001f",
      ),
    );
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

function byIdentity(left: StateChange, right: StateChange): number {
  return left.sourceEventId.localeCompare(right.sourceEventId) || left.sourceVersion - right.sourceVersion;
}

function requireChange(change: StateChange): void {
  if (change.sourceEventId.trim() === "") throw new TypeError("source event id is required");
  if (!Number.isInteger(change.sourceVersion) || change.sourceVersion < 1) {
    throw new TypeError("source version must be a positive integer");
  }
  if (Number.isNaN(Date.parse(change.occurredAt))) throw new TypeError("occurred at needs an explicit timezone");
}
