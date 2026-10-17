export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS datasets (
  id TEXT PRIMARY KEY,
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
CREATE INDEX IF NOT EXISTS datasets_owner_idx ON datasets (owner_id);

CREATE TABLE IF NOT EXISTS event_chunks (
  dataset_id TEXT NOT NULL REFERENCES datasets (id),
  sequence INTEGER NOT NULL,
  events_json TEXT NOT NULL,
  PRIMARY KEY (dataset_id, sequence)
);

CREATE TABLE IF NOT EXISTS quota_counters (
  owner_id TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (owner_id, resource_type)
);

CREATE TABLE IF NOT EXISTS tombstones (
  dataset_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  actor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  reference TEXT NOT NULL,
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commitments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  scenario_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  canonical_json TEXT NOT NULL,
  digest TEXT NOT NULL,
  salt_iv TEXT NOT NULL,
  salt_ciphertext TEXT NOT NULL,
  created_at TEXT NOT NULL,
  source_deleted INTEGER NOT NULL DEFAULT 0,
  UNIQUE (owner_id, scenario_id)
);
CREATE INDEX IF NOT EXISTS commitments_dataset_idx ON commitments (owner_id, dataset_id);

CREATE TABLE IF NOT EXISTS attestation_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  commitment_id TEXT NOT NULL,
  chain_id INTEGER NOT NULL,
  contract_address TEXT NOT NULL,
  block_number INTEGER NOT NULL,
  result TEXT NOT NULL,
  reason TEXT NOT NULL,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS baseline_signoffs (
  owner_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  censoring_policy TEXT NOT NULL,
  calendar_json TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, dataset_id)
);

CREATE TABLE IF NOT EXISTS candidate_findings (
  owner_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  activity TEXT NOT NULL,
  finding TEXT NOT NULL CHECK (finding IN ('confirmed_constraint', 'policy_wait', 'data_artifact', 'other')),
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, dataset_id, activity)
);

CREATE TABLE IF NOT EXISTS expected_repeats (
  owner_id TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  activity TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, dataset_id, activity)
);

CREATE TABLE IF NOT EXISTS error_band_agreements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  median_ms INTEGER NOT NULL CHECK (median_ms >= 0),
  p95_ms INTEGER NOT NULL CHECK (p95_ms >= 0),
  sla_fraction REAL NOT NULL CHECK (sla_fraction >= 0 AND sla_fraction <= 1),
  agreed_at TEXT NOT NULL
);
`;
