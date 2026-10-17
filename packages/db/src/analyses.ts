import type { DatabaseSync } from "node:sqlite";

export function recordAnalysis(
  db: DatabaseSync,
  input: { tenantId: string; datasetId: string; engineVersion: string; resultJson: string; createdAt: string },
): { ok: true } | { ok: false; reason: "duplicate" } {
  if (input.tenantId.trim() === "" || input.datasetId.trim() === "" || input.engineVersion.trim() === "") {
    throw new TypeError("tenant, dataset, and engine version are required");
  }
  try {
    db.prepare(
      `INSERT INTO analyses (tenant_id, dataset_id, engine_version, result_json, created_at) VALUES (?, ?, ?, ?, ?)`,
    ).run(input.tenantId, input.datasetId, input.engineVersion, input.resultJson, input.createdAt);
    return { ok: true };
  } catch (error) {
    if (isUniqueConstraint(error)) return { ok: false, reason: "duplicate" };
    throw error;
  }
}

function isUniqueConstraint(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("errcode" in error)) return false;
  return (Number(error.errcode) & 0xff) === 19;
}
