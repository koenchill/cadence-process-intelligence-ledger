import { createHash, randomBytes } from "node:crypto";
import { assertCalendar, type CalendarPolicy } from "@cadence/domain";
import { canonicalize } from "./canonical.ts";

export const SCHEMA_ID = "process-evidence/1";
export const CENSORING_POLICY = "start-cohort-p99-v1";

const SALT_HEX = /^[0-9a-f]{64}$/;

export type ReviewState = "pending" | "approved" | "rejected";

export type EvidenceCase = {
  caseId: string;
  cycleMs: number;
  modeledCycleMs: number;
  adopted: boolean;
};

export type EvidenceInput = {
  engineVersion: string;
  datasetDigest: string;
  calendar: CalendarPolicy;
  censoringPolicy?: string;
  scenario: {
    activity: string;
    adoption: number;
    waitingReduction: number;
    executionReduction: number;
    seed: string;
    hash: string;
  };
  cases: readonly EvidenceCase[];
  review: {
    state: ReviewState;
    selfReview: boolean;
  };
  createdAt: string;
  saltHex?: string;
};

export type EvidenceRecord = {
  schemaId: typeof SCHEMA_ID;
  canonical: string;
  digest: string;
  saltHex: string;
};

export function buildEvidence(input: EvidenceInput): EvidenceRecord {
  assertCalendar(input.calendar);
  if (!SALT_HEX.test(input.datasetDigest)) throw new TypeError("dataset digest must be lowercase sha256 hex");
  const saltHex = input.saltHex ?? randomBytes(32).toString("hex");
  if (!SALT_HEX.test(saltHex)) throw new TypeError("salt must be 32 lowercase hex bytes");
  if (input.review.state !== "pending" && input.review.state !== "approved" && input.review.state !== "rejected") {
    throw new TypeError("review state is invalid");
  }
  const snapshot = {
    calendar: normalizeCalendar(input.calendar),
    cases: [...input.cases]
      .map((item) => ({
        adopted: item.adopted,
        case_id: item.caseId,
        cycle_ms: item.cycleMs,
        modeled_cycle_ms: item.modeledCycleMs,
      }))
      .sort((left, right) => (left.case_id < right.case_id ? -1 : left.case_id > right.case_id ? 1 : 0)),
    censoring_policy: input.censoringPolicy ?? CENSORING_POLICY,
    created_at: input.createdAt,
    dataset_digest: input.datasetDigest,
    engine_version: input.engineVersion,
    review: { self_review: input.review.selfReview, state: input.review.state },
    salt: saltHex,
    scenario: {
      activity: input.scenario.activity,
      adoption: input.scenario.adoption,
      execution_reduction: input.scenario.executionReduction,
      hash: input.scenario.hash,
      seed: input.scenario.seed,
      waiting_reduction: input.scenario.waitingReduction,
    },
    schema_id: SCHEMA_ID,
  };
  const canonical = canonicalize(snapshot);
  return { schemaId: SCHEMA_ID, canonical, digest: digestCanonical(canonical), saltHex };
}

export function digestCanonical(canonical: string): string {
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function normalizeCalendar(calendar: CalendarPolicy): Record<string, unknown> {
  if (calendar.kind === "24x7") return { kind: "24x7" };
  return {
    endMinute: calendar.endMinute,
    holidays: [...new Set(calendar.holidays)].sort(),
    kind: "business",
    startMinute: calendar.startMinute,
    timeZone: calendar.timeZone,
    workingDays: [...new Set(calendar.workingDays)].sort((left, right) => left - right),
  };
}
