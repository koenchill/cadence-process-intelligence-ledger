export const ALERTS = [
  { id: "connector_lag", owner: "integration_admin" },
  { id: "auth_failures", owner: "tenant_admin" },
  { id: "cross_tenant", owner: "platform_operator" },
  { id: "queue_backlog", owner: "platform_operator" },
  { id: "action_delivery", owner: "process_owner" },
  { id: "attestation_mismatch", owner: "auditor" },
  { id: "schema_drift", owner: "integration_admin" },
  { id: "backup_failure", owner: "platform_operator" },
] as const;

export type AlertId = (typeof ALERTS)[number]["id"];

export type AuditRecord = {
  actor: string;
  tenantId: string;
  action: string;
  object: string;
  result: string;
  at: string;
  correlationId: string;
};

/** An external outage does not block a completed analysis. The drill records that. */
export function alertDrill(id: AlertId): { id: AlertId; owner: string; blocksCompletedAnalysis: false } {
  const alert = ALERTS.find((item) => item.id === id);
  if (!alert) throw new TypeError("unknown alert");
  return { id: alert.id, owner: alert.owner, blocksCompletedAnalysis: false };
}

/** SIEM line. Event content passed in `extra` is not copied. */
export function auditRecord(input: AuditRecord & { extra?: Record<string, unknown> }): AuditRecord {
  for (const value of [input.actor, input.tenantId, input.action, input.object, input.result, input.at, input.correlationId]) {
    if (value.trim() === "") throw new TypeError("audit fields are required");
  }
  return {
    actor: input.actor,
    tenantId: input.tenantId,
    action: input.action,
    object: input.object,
    result: input.result,
    at: input.at,
    correlationId: input.correlationId,
  };
}
