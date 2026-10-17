import { predictionError, withinAgreedBand, type ErrorBand, type MetricTriple } from "./overview.ts";
import { cycleDistribution, type DistributionSummary } from "./scenario.ts";
import type { CalendarPolicy, NormalizedEvent } from "./types.ts";

/** Finance has not supplied labor or cost inputs. These stay unset. */
export const UNSET_FINANCE = { cash: null, fte: null } as const;

/** Not built. A realization error is the reason to revisit them. */
export const DEFERRED_ANALYSIS = ["simulation", "document_extraction", "resource_calendars"] as const;

export class ObservationWindowError extends Error {
  readonly reason: "undeclared" | "invalid" | "overlap";

  constructor(reason: "undeclared" | "invalid" | "overlap") {
    super(
      reason === "undeclared"
        ? "observation window is undeclared"
        : reason === "invalid"
          ? "observation window is invalid"
          : "observation window overlaps an existing cycle",
    );
    this.name = "ObservationWindowError";
    this.reason = reason;
  }
}

export type ObservationWindow = { start: string; end: string };

export type RealizationReport = {
  engineVersion: string;
  window: ObservationWindow;
  predicted: MetricTriple;
  actual: MetricTriple;
  error: MetricTriple;
  withinBand: boolean;
  cash: null;
  fte: null;
};

export function buildRealizationReport(input: {
  engineVersion: string;
  predicted: DistributionSummary;
  actualEvents: readonly NormalizedEvent[];
  calendar: CalendarPolicy;
  slaMs: number;
  windowStart: string;
  windowEnd: string;
  priorWindows: readonly ObservationWindow[];
  band: ErrorBand;
}): RealizationReport {
  if (input.engineVersion.trim() === "") throw new TypeError("engine version is required");
  const window = declareWindow(input.windowStart, input.windowEnd);
  if (input.priorWindows.some((prior) => windowsOverlap(window, declareWindow(prior.start, prior.end)))) {
    throw new ObservationWindowError("overlap");
  }
  const actual = cycleDistribution(input.actualEvents, input.calendar, input.slaMs);
  const predicted = toTriple(input.predicted);
  const actualTriple = toTriple(actual);
  const error = predictionError(predicted, actualTriple);
  return {
    engineVersion: input.engineVersion,
    window,
    predicted,
    actual: actualTriple,
    error,
    withinBand: withinAgreedBand(error, input.band),
    cash: null,
    fte: null,
  };
}

/** The baseline holds only after two cycles, and only when every cycle is inside the agreed band. */
export function baselineHolds(cycles: readonly { withinBand: boolean }[]): boolean {
  return cycles.length >= 2 && cycles.every((cycle) => cycle.withinBand);
}

function declareWindow(start: string, end: string): ObservationWindow {
  if (start.trim() === "" || end.trim() === "") throw new ObservationWindowError("undeclared");
  const startMs = parseBound(start);
  const endMs = parseBound(end);
  if (startMs === null || endMs === null || endMs <= startMs) throw new ObservationWindowError("invalid");
  return { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() };
}

function windowsOverlap(left: ObservationWindow, right: ObservationWindow): boolean {
  return Date.parse(left.start) < Date.parse(right.end) && Date.parse(right.start) < Date.parse(left.end);
}

function parseBound(value: string): number | null {
  if (!value.includes("T") || !/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function toTriple(summary: DistributionSummary): MetricTriple {
  return { medianMs: summary.medianMs, p95Ms: summary.p95Ms, slaFraction: summary.slaAttainment };
}
