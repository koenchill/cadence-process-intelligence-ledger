import { createHmac, timingSafeEqual } from "node:crypto";

/** Local HS256 tokens for tests. A customer IdP and its JWKS are not fetched here. */
const PINNED_HEADER = base64url(Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })));

export type TokenClaims = {
  issuer: string;
  audience: string;
  expiresAtSec: number;
  subject: string;
  tenantId: string;
  nonce: string;
};

export class TokenError extends Error {
  constructor(message = "token rejected") {
    super(message);
    this.name = "TokenError";
  }
}

export class TenantMismatchError extends Error {
  constructor() {
    super("tenant does not match the session");
    this.name = "TenantMismatchError";
  }
}

export function signTestToken(claims: TokenClaims, secret: Buffer): string {
  assertSecret(secret);
  const payload = base64url(
    Buffer.from(
      JSON.stringify({
        iss: claims.issuer,
        aud: claims.audience,
        exp: claims.expiresAtSec,
        sub: claims.subject,
        tenant_id: claims.tenantId,
        nonce: claims.nonce,
      }),
    ),
  );
  const signingInput = `${PINNED_HEADER}.${payload}`;
  const signature = base64url(createHmac("sha256", secret).update(signingInput).digest());
  return `${signingInput}.${signature}`;
}

export function verifyTestToken(
  token: string,
  secret: Buffer,
  expected: { issuer: string; audience: string; nowSec: number },
): TokenClaims {
  assertSecret(secret);
  const parts = token.split(".");
  if (parts.length !== 3) throw new TokenError();
  const [header, payload, signature] = parts;
  if (header !== PINNED_HEADER || payload === undefined || signature === undefined) throw new TokenError();
  const expectedSignature = createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  const actual = fromBase64url(signature);
  if (actual.length !== expectedSignature.length || !timingSafeEqual(actual, expectedSignature)) throw new TokenError();
  return readClaims(payload, expected);
}

/** The tenant is the one in the verified session. A request field cannot replace it. */
export function bindTenant(sessionTenant: string, requestedTenant?: string): string {
  if (sessionTenant.trim() === "") throw new TypeError("tenant is required");
  if (requestedTenant !== undefined && requestedTenant !== sessionTenant) throw new TenantMismatchError();
  return sessionTenant;
}

function readClaims(payload: string, expected: { issuer: string; audience: string; nowSec: number }): TokenClaims {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64url(payload).toString("utf8"));
  } catch {
    throw new TokenError();
  }
  if (!isRecord(parsed)) throw new TokenError();
  const issuer = requiredString(parsed.iss);
  const audience = requiredString(parsed.aud);
  const subject = requiredString(parsed.sub);
  const tenantId = requiredString(parsed.tenant_id);
  const nonce = requiredString(parsed.nonce);
  const expiresAtSec = parsed.exp;
  if (issuer !== expected.issuer || audience !== expected.audience) throw new TokenError();
  if (!Number.isInteger(expiresAtSec) || (expiresAtSec as number) <= expected.nowSec) throw new TokenError();
  if (nonce.length > 128) throw new TokenError();
  return { issuer, audience, expiresAtSec: expiresAtSec as number, subject, tenantId, nonce };
}

function requiredString(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") throw new TokenError();
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertSecret(secret: Buffer): void {
  if (secret.length < 32) throw new TypeError("token secret must be at least 32 bytes");
}

function base64url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

function fromBase64url(value: string): Buffer {
  return Buffer.from(value, "base64url");
}
