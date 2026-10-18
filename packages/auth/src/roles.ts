export const ROLES = [
  "analyst",
  "reviewer",
  "process_owner",
  "auditor",
  "integration_admin",
  "tenant_admin",
  "platform_operator",
] as const;

export type Role = (typeof ROLES)[number];

export const ACTIONS = [
  "import",
  "prepare_scenario",
  "review_scenario",
  "sign_baseline",
  "validate_candidate",
  "authorize_action",
  "read_evidence",
  "read_audit",
  "manage_connector",
  "manage_members",
  "chain_opt_in",
  "break_glass",
] as const;

export type Action = (typeof ACTIONS)[number];

const GRANTS: Record<Role, readonly Action[]> = {
  analyst: ["import", "prepare_scenario"],
  reviewer: ["read_evidence", "review_scenario"],
  process_owner: ["sign_baseline", "validate_candidate", "authorize_action", "read_evidence"],
  auditor: ["read_evidence", "read_audit"],
  integration_admin: ["manage_connector"],
  tenant_admin: ["manage_members", "chain_opt_in"],
  platform_operator: ["break_glass"],
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** A subject may hold several roles. Grants combine. They do not include another tenant. */
export function allows(roles: readonly Role[], action: Action): boolean {
  return roles.some((role) => GRANTS[role].includes(action));
}

export type BreakGlassGrant = {
  logged: boolean;
  expiresAtMs: number;
};

/** A platform operator reads tenant data only with a logged grant that is still open. */
export function canReadTenantData(roles: readonly Role[], grant: BreakGlassGrant | null, nowMs: number): boolean {
  if (!allows(roles, "break_glass") || grant === null || !grant.logged) return false;
  return nowMs < grant.expiresAtMs;
}
