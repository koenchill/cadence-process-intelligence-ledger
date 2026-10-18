export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS datasets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  source TEXT,
  window_start TEXT NOT NULL,
  window_end TEXT NOT NULL,
  calendar_json TEXT NOT NULL,
  digest TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS datasets_tenant_owner_idx ON datasets (tenant_id, owner_id);

CREATE TABLE IF NOT EXISTS event_chunks (
  tenant_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL REFERENCES datasets (id),
  sequence INTEGER NOT NULL,
  events_json TEXT NOT NULL,
  PRIMARY KEY (dataset_id, sequence)
);

CREATE TABLE IF NOT EXISTS quota_counters (
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (tenant_id, owner_id, resource_type)
);

CREATE TABLE IF NOT EXISTS tombstones (
  dataset_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  actor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  reference TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commitments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  canonical_json TEXT NOT NULL,
  digest TEXT NOT NULL,
  salt_iv TEXT NOT NULL,
  salt_ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL,
  source_deleted INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, owner_id, scenario_id)
);
CREATE INDEX IF NOT EXISTS commitments_dataset_idx ON commitments (tenant_id, owner_id, dataset_id);

CREATE TABLE IF NOT EXISTS attestation_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  commitment_id TEXT NOT NULL,
  chain_id INTEGER NOT NULL,
  contract_address TEXT NOT NULL,
  block_number INTEGER NOT NULL,
  result TEXT NOT NULL,
  reason TEXT NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS baseline_signoffs (
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  censoring_policy TEXT NOT NULL,
  calendar_json TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, owner_id, dataset_id)
);

CREATE TABLE IF NOT EXISTS candidate_findings (
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  activity TEXT NOT NULL,
  finding TEXT NOT NULL CHECK (finding IN ('confirmed_constraint', 'policy_wait', 'data_artifact', 'other')),
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, owner_id, dataset_id, activity)
);

CREATE TABLE IF NOT EXISTS expected_repeats (
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  activity TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id, owner_id, dataset_id, activity)
);

CREATE TABLE IF NOT EXISTS error_band_agreements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  median_ms INTEGER NOT NULL CHECK (median_ms >= 0),
  p95_ms INTEGER NOT NULL CHECK (p95_ms >= 0),
  sla_fraction REAL NOT NULL CHECK (sla_fraction >= 0 AND sla_fraction <= 1),
  agreed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  tenant_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN (
    'analyst', 'reviewer', 'process_owner', 'auditor', 'integration_admin', 'tenant_admin', 'platform_operator'
  )),
  disabled_at TEXT,
  PRIMARY KEY (tenant_id, subject, role)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  nonce TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  UNIQUE (tenant_id, subject, nonce)
);
`;
