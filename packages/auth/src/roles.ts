import { SESSION_TTL_MS } from "./session.ts";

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
  openedAtMs: number;
  expiresAtMs: number;
};

/** Same bound as a server session. A longer grant does not open. */
export const DIAGNOSTIC_WINDOW_MS = SESSION_TTL_MS;

export function openDiagnosticGrant(nowMs: number): BreakGlassGrant {
  if (!Number.isInteger(nowMs) || nowMs < 0) throw new TypeError("now must be a whole millisecond count");
  return { logged: true, openedAtMs: nowMs, expiresAtMs: nowMs + DIAGNOSTIC_WINDOW_MS };
}

/** A platform operator reads tenant data only with a logged grant inside the diagnostic window. */
export function canReadTenantData(roles: readonly Role[], grant: BreakGlassGrant | null, nowMs: number): boolean {
  if (!allows(roles, "break_glass") || grant === null || !grant.logged) return false;
  if (!Number.isInteger(grant.openedAtMs) || !Number.isInteger(grant.expiresAtMs)) return false;
  if (grant.expiresAtMs < grant.openedAtMs || grant.expiresAtMs - grant.openedAtMs > DIAGNOSTIC_WINDOW_MS) return false;
  return nowMs >= grant.openedAtMs && nowMs < grant.expiresAtMs;
}
