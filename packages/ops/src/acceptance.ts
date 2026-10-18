/** What this repository can say. A missing report stays missing. */
export const ASSURANCE = {
  penTest: "not_performed",
  soc2TypeI: "not_issued",
  soc2TypeII: "not_started",
  dpa: "unsigned",
  subprocessors: [] as const,
  regions: ["eu", "us"] as const,
  securityContact: "unset",
} as const;

export const QUESTIONNAIRE = [
  { control: "threat_model", evidence: "docs/stride.md" },
  { control: "security_headers", evidence: "apps/pilot/src/headers.ts" },
  { control: "tenant_opt_in", evidence: "packages/chain/src/verifier.ts" },
  { control: "deprovision", evidence: "packages/auth/src/session.ts" },
  { control: "pen_test", evidence: "not_performed" },
  { control: "soc2_type_i", evidence: "not_issued" },
] as const;

/** Named scope for a later third-party test. No report is stored. */
export const PEN_TEST_SCOPE = [
  "tenant_tampering",
  "malicious_content",
  "oversized_import",
  "forged_receipt",
  "fake_contract",
  "wallet_injection",
  "digest_replay",
] as const;

/** Code locations a Type I examination would read. Evidence has not been collected. */
export const SOC2_CONTROLS = [
  { id: "access", evidence: "packages/auth/src/roles.ts", collected: false },
  { id: "change", evidence: "docs/rollback-drill.md", collected: false },
  { id: "logging", evidence: "packages/ops/src/assurance.ts", collected: false },
  { id: "vulnerability", evidence: "packages/ops/src/audit.ts", collected: false },
  { id: "encryption", evidence: "packages/evidence/src/salt.ts", collected: false },
  { id: "retention", evidence: "packages/ops/src/acceptance.ts", collected: false },
] as const;

export const SOC2_OBSERVATION = { started: false } as const;

export const RETENTION = [
  { store: "datasets", rule: "tombstone on delete; encrypted backups keep copies until they age out" },
  { store: "evidence", rule: "commitment bytes remain after the dataset is deleted" },
  { store: "idempotency_keys", rule: "30 days" },
  { store: "sessions", rule: "15 minutes" },
] as const;

export function mayDelete(input: { legalHold: boolean }): { ok: true } | { ok: false; reason: "legal_hold" } {
  if (input.legalHold) return { ok: false, reason: "legal_hold" };
  return { ok: true };
}
