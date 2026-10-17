/** Analysis engine identity stamped on every result. Bump when a formula changes. */
export const ENGINE_VERSION = "1.0.0";

export type CaseStatus = "open" | "closed";

export type AroundTheClockCalendar = {
  kind: "24x7";
};

export type BusinessCalendar = {
  kind: "business";
  timeZone: string;
  /** ISO weekdays, Monday = 1 through Sunday = 7. */
  workingDays: readonly number[];
  /** Inclusive start, exclusive end, minutes from local midnight. Overnight shifts are rejected. */
  startMinute: number;
  endMinute: number;
  /** Civil dates YYYY-MM-DD in `timeZone`. */
  holidays: readonly string[];
};

export type CalendarPolicy = AroundTheClockCalendar | BusinessCalendar;

export type RawEvent = {
  caseId: string;
  activity: string;
  startedAt: string;
  completedAt: string;
  resource?: string;
  caseStatus?: CaseStatus;
};

export type NormalizedEvent = {
  caseId: string;
  activity: string;
  startedAt: string;
  completedAt: string;
  resource?: string;
  caseStatus: CaseStatus;
};

export const REJECTION_REASONS = [
  "missing_identifier",
  "invalid_case_status",
  "malformed_date",
  "missing_timezone",
  "invalid_interval",
  "outside_window",
  "duplicate",
  "inconsistent_case_status",
] as const;

export type RejectionReason = (typeof REJECTION_REASONS)[number];

export type RejectionCounts = Record<RejectionReason, number>;

export type ImportWindow = {
  windowStart: string;
  windowEnd: string;
};

export type ValidatedImport = {
  engineVersion: string;
  windowStart: string;
  windowEnd: string;
  events: NormalizedEvent[];
  rejections: RejectionCounts;
  rejectedCount: number;
};

export type CaseRecord = {
  caseId: string;
  startMs: number;
  endMs: number;
  open: boolean;
  cycleMs: number;
};

export type CohortSummary = {
  caseCount: number;
  closedCount: number;
  openCount: number;
  medianCycleMs: number | null;
  p95CycleMs: number | null;
};

export type BaselineReport = {
  engineVersion: string;
  calendar: CalendarPolicy;
  /** Type-7 percentile of closed-case cycle times, in calendar milliseconds. */
  p99CycleMs: number | null;
  includedCaseIds: string[];
  excludedCaseIds: string[];
  openCaseIds: string[];
  cohort: CohortSummary;
  /** Present when at least one accepted event declared caseStatus "open". */
  kaplanMeierMedianCycleMs: number | null;
};
