import type { DatabaseSync } from "node:sqlite";
import {
  ENGINE_VERSION,
  ObservationWindowError,
  buildRealizationReport,
  type RealizationReport,
} from "@cadence/domain";
import { latestErrorBand } from "./signoff.ts";
import { createStore } from "./store.ts";

export type RealizationResult =
  | { ok: true; report: RealizationReport }
  | { ok: false; reason: "not_found" | "not_approved" | "no_band" | "engine_mismatch" | "undeclared" | "invalid" | "overlap" };

export function recordRealization(
  db: DatabaseSync,
  input: {
    tenantId: string;
    ownerId: string;
    scenarioId: string;
    datasetId: string;
    predicted: RealizationReport["predicted"] & { engineVersion: string };
    slaMs: number;
    recordedAt: string;
  },
): RealizationResult {
  if (input.predicted.engineVersion !== ENGINE_VERSION) return { ok: false, reason: "engine_mismatch" };
  const dataset = createStore(db).get(input.tenantId, input.ownerId, input.datasetId);
  if (!dataset) return { ok: false, reason: "not_found" };
  const approved = db
    .prepare(`SELECT id FROM commitments WHERE tenant_id = ? AND owner_id = ? AND scenario_id = ?`)
    .get(input.tenantId, input.ownerId, input.scenarioId);
  if (!approved) return { ok: false, reason: "not_approved" };
  const band = latestErrorBand(db, input.tenantId, input.ownerId);
  if (!band) return { ok: false, reason: "no_band" };

  db.exec("BEGIN IMMEDIATE");
  try {
    const prior = priorWindows(db, input.tenantId, input.ownerId, input.scenarioId);
    const report = buildRealizationReport({
      engineVersion: ENGINE_VERSION,
      predicted: {
        medianMs: input.predicted.medianMs,
        p95Ms: input.predicted.p95Ms,
        meanMs: null,
        slaAttainment: input.predicted.slaFraction,
      },
      actualEvents: dataset.events,
      calendar: dataset.calendar,
      slaMs: input.slaMs,
      windowStart: dataset.windowStart,
      windowEnd: dataset.windowEnd,
      priorWindows: prior,
      band,
    });
    db.prepare(
      `INSERT INTO realizations (
        tenant_id, owner_id, scenario_id, dataset_id, engine_version, window_start, window_end,
        predicted_median_ms, predicted_p95_ms, predicted_sla,
        actual_median_ms, actual_p95_ms, actual_sla,
        error_median_ms, error_p95_ms, error_sla,
        within_band, cash, fte, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`,
    ).run(
      input.tenantId,
      input.ownerId,
      input.scenarioId,
      input.datasetId,
      report.engineVersion,
      report.window.start,
      report.window.end,
      report.predicted.medianMs,
      report.predicted.p95Ms,
      report.predicted.slaFraction,
      report.actual.medianMs,
      report.actual.p95Ms,
      report.actual.slaFraction,
      report.error.medianMs,
      report.error.p95Ms,
      report.error.slaFraction,
      report.withinBand ? 1 : 0,
      input.recordedAt,
    );
    db.exec("COMMIT");
    return { ok: true, report };
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // The transaction may already have been rolled back.
    }
    if (error instanceof ObservationWindowError) return { ok: false, reason: error.reason };
    throw error;
  }
}

export function listRealizations(
  db: DatabaseSync,
  tenantId: string,
  ownerId: string,
  scenarioId: string,
): RealizationReport[] {
  const rows = db
    .prepare(
      `SELECT engine_version, window_start, window_end,
              predicted_median_ms, predicted_p95_ms, predicted_sla,
              actual_median_ms, actual_p95_ms, actual_sla,
              error_median_ms, error_p95_ms, error_sla, within_band
       FROM realizations
       WHERE tenant_id = ? AND owner_id = ? AND scenario_id = ?
       ORDER BY window_start, id`,
    )
    .all(tenantId, ownerId, scenarioId) as {
    engine_version: string;
    window_start: string;
    window_end: string;
    predicted_median_ms: number | null;
    predicted_p95_ms: number | null;
    predicted_sla: number | null;
    actual_median_ms: number | null;
    actual_p95_ms: number | null;
    actual_sla: number | null;
    error_median_ms: number | null;
    error_p95_ms: number | null;
    error_sla: number | null;
    within_band: number;
  }[];
  return rows.map((row) => ({
    engineVersion: row.engine_version,
    window: { start: row.window_start, end: row.window_end },
    predicted: { medianMs: row.predicted_median_ms, p95Ms: row.predicted_p95_ms, slaFraction: row.predicted_sla },
    actual: { medianMs: row.actual_median_ms, p95Ms: row.actual_p95_ms, slaFraction: row.actual_sla },
    error: { medianMs: row.error_median_ms, p95Ms: row.error_p95_ms, slaFraction: row.error_sla },
    withinBand: row.within_band === 1,
    cash: null,
    fte: null,
  }));
}

function priorWindows(db: DatabaseSync, tenantId: string, ownerId: string, scenarioId: string) {
  const rows = db
    .prepare(
      `SELECT window_start, window_end FROM realizations WHERE tenant_id = ? AND owner_id = ? AND scenario_id = ?`,
    )
    .all(tenantId, ownerId, scenarioId) as { window_start: string; window_end: string }[];
  return rows.map((row) => ({ start: row.window_start, end: row.window_end }));
}
