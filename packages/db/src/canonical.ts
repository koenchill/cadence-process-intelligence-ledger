import type { DatabaseSync } from "node:sqlite";

export const RLS_TABLES = [
  "datasets",
  "event_chunks",
  "quota_counters",
  "tombstones",
  "audit",
  "commitments",
  "attestation_checks",
  "baseline_signoffs",
  "candidate_findings",
  "expected_repeats",
  "error_band_agreements",
  "memberships",
  "sessions",
  "analyses",
  "realizations",
] as const;

const POLICY = RLS_TABLES.map(
  (table) => `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
CREATE POLICY ${table}_tenant ON ${table}
  USING (tenant_id = current_setting('cadence.tenant_id', false))
  WITH CHECK (tenant_id = current_setting('cadence.tenant_id', false));`,
).join("\n");

/** PostgreSQL policy for the application role. This file is not executed in CI. */
export const POSTGRES_RLS_SQL = `CREATE ROLE cadence_app LOGIN;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cadence_app;
${POLICY}
`;

export type CanonicalRecord = {
  commitments: {
    id: string;
    canonicalJson: string;
    digest: string;
    saltIv: string;
    saltCiphertext: string;
  }[];
  signoffs: {
    tenantId: string;
    ownerId: string;
    datasetId: string;
    engineVersion: string;
    censoringPolicy: string;
    calendarJson: string;
    signedAt: string;
  }[];
  findings: {
    tenantId: string;
    ownerId: string;
    datasetId: string;
    activity: string;
    finding: string;
    recordedAt: string;
  }[];
};

export function readCanonical(db: DatabaseSync): CanonicalRecord {
  const commitments = db
    .prepare(
      `SELECT id, canonical_json, digest, salt_iv, salt_ciphertext
       FROM commitments ORDER BY id`,
    )
    .all() as {
    id: string;
    canonical_json: string;
    digest: string;
    salt_iv: string;
    salt_ciphertext: string;
  }[];
  const signoffs = db
    .prepare(
      `SELECT tenant_id, owner_id, dataset_id, engine_version, censoring_policy, calendar_json, signed_at
       FROM baseline_signoffs ORDER BY tenant_id, owner_id, dataset_id`,
    )
    .all() as {
    tenant_id: string;
    owner_id: string;
    dataset_id: string;
    engine_version: string;
    censoring_policy: string;
    calendar_json: string;
    signed_at: string;
  }[];
  const findings = db
    .prepare(
      `SELECT tenant_id, owner_id, dataset_id, activity, finding, recorded_at
       FROM candidate_findings ORDER BY tenant_id, owner_id, dataset_id, activity`,
    )
    .all() as {
    tenant_id: string;
    owner_id: string;
    dataset_id: string;
    activity: string;
    finding: string;
    recorded_at: string;
  }[];
  return {
    commitments: commitments.map((row) => ({
      id: row.id,
      canonicalJson: row.canonical_json,
      digest: row.digest,
      saltIv: row.salt_iv,
      saltCiphertext: row.salt_ciphertext,
    })),
    signoffs: signoffs.map((row) => ({
      tenantId: row.tenant_id,
      ownerId: row.owner_id,
      datasetId: row.dataset_id,
      engineVersion: row.engine_version,
      censoringPolicy: row.censoring_policy,
      calendarJson: row.calendar_json,
      signedAt: row.signed_at,
    })),
    findings: findings.map((row) => ({
      tenantId: row.tenant_id,
      ownerId: row.owner_id,
      datasetId: row.dataset_id,
      activity: row.activity,
      finding: row.finding,
      recordedAt: row.recorded_at,
    })),
  };
}

export function compareCanonical(
  before: CanonicalRecord,
  after: CanonicalRecord,
): { equal: true } | { equal: false; changed: string[] } {
  const changed = [
    ...diffRows("commitment", before.commitments, after.commitments, (row) => row.id),
    ...diffRows("signoff", before.signoffs, after.signoffs, (row) => `${row.tenantId}/${row.ownerId}/${row.datasetId}`),
    ...diffRows(
      "finding",
      before.findings,
      after.findings,
      (row) => `${row.tenantId}/${row.ownerId}/${row.datasetId}/${row.activity}`,
    ),
  ];
  if (changed.length === 0) return { equal: true };
  return { equal: false, changed };
}

function diffRows<T>(label: string, before: readonly T[], after: readonly T[], key: (row: T) => string): string[] {
  const left = new Map(before.map((row) => [key(row), JSON.stringify(row)]));
  const right = new Map(after.map((row) => [key(row), JSON.stringify(row)]));
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  return keys.filter((id) => left.get(id) !== right.get(id)).map((id) => `${label}:${id}`);
}
