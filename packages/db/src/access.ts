import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  isRole,
  membershipActive,
  sessionExpiryMs,
  sessionOpen,
  TokenError,
  verifyIdToken,
  type IdentityProvider,
  type Role,
} from "@cadence/auth";

export type SessionAccess =
  | { ok: true; sessionId: string; tenantId: string; subject: string; roles: Role[] }
  | { ok: false; reason: "unknown" | "expired" | "disabled" | "not_a_member" | "replayed" | "rejected" };

export function grantRole(db: DatabaseSync, tenantId: string, subject: string, role: Role): void {
  requireMember(tenantId, subject);
  db.prepare(`INSERT INTO memberships (tenant_id, subject, role, disabled_at) VALUES (?, ?, ?, NULL)`).run(
    tenantId,
    subject,
    role,
  );
}

export function disableMember(db: DatabaseSync, tenantId: string, subject: string, disabledAt: string): void {
  requireMember(tenantId, subject);
  const updated = db
    .prepare(`UPDATE memberships SET disabled_at = ? WHERE tenant_id = ? AND subject = ? AND disabled_at IS NULL`)
    .run(disabledAt, tenantId, subject);
  if (updated.changes < 1) throw new Error("no active membership to disable");
}

export async function openSession(
  db: DatabaseSync,
  token: string,
  provider: IdentityProvider,
  nowMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<SessionAccess> {
  let claims;
  try {
    claims = await verifyIdToken(token, provider, Math.floor(nowMs / 1000), fetchImpl);
  } catch (error) {
    if (error instanceof TokenError) return { ok: false, reason: "rejected" };
    throw error;
  }
  const roles = activeRoles(db, claims.tenantId, claims.subject, nowMs);
  if (roles === null) return { ok: false, reason: "disabled" };
  if (roles.length === 0) return { ok: false, reason: "not_a_member" };
  const expiresAtMs = sessionExpiryMs(nowMs, claims.expiresAtSec);
  const sessionId = randomUUID();
  try {
    db.prepare(`INSERT INTO sessions (id, tenant_id, subject, nonce, expires_at_ms) VALUES (?, ?, ?, ?, ?)`).run(
      sessionId,
      claims.tenantId,
      claims.subject,
      claims.nonce,
      expiresAtMs,
    );
  } catch (error) {
    if (isUniqueConstraint(error)) return { ok: false, reason: "replayed" };
    throw error;
  }
  return { ok: true, sessionId, tenantId: claims.tenantId, subject: claims.subject, roles };
}

export function authorize(db: DatabaseSync, sessionId: string, nowMs: number): SessionAccess {
  const session = db
    .prepare(`SELECT tenant_id, subject, expires_at_ms FROM sessions WHERE id = ?`)
    .get(sessionId) as { tenant_id: string; subject: string; expires_at_ms: number } | undefined;
  if (!session) return { ok: false, reason: "unknown" };
  if (!sessionOpen(session.expires_at_ms, nowMs)) return { ok: false, reason: "expired" };
  const roles = activeRoles(db, session.tenant_id, session.subject, nowMs);
  if (roles === null) return { ok: false, reason: "disabled" };
  if (roles.length === 0) return { ok: false, reason: "not_a_member" };
  return { ok: true, sessionId, tenantId: session.tenant_id, subject: session.subject, roles };
}

function activeRoles(db: DatabaseSync, tenantId: string, subject: string, nowMs: number): Role[] | null {
  const rows = db
    .prepare(`SELECT role, disabled_at FROM memberships WHERE tenant_id = ? AND subject = ? ORDER BY role`)
    .all(tenantId, subject) as { role: string; disabled_at: string | null }[];
  if (rows.length === 0) return [];
  const active = rows.filter((row) => membershipActive(row.disabled_at === null ? null : Date.parse(row.disabled_at), nowMs));
  if (active.length === 0) return null;
  return active.map((row) => {
    if (!isRole(row.role)) throw new Error(`unknown role ${row.role}`);
    return row.role;
  });
}

function requireMember(tenantId: string, subject: string): void {
  if (tenantId.trim() === "" || subject.trim() === "") throw new TypeError("tenant and subject are required");
}

function isUniqueConstraint(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("errcode" in error)) return false;
  const code = Number(error.errcode);
  return (code & 0xff) === 19;
}
