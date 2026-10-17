import { createPublicKey, verify as cryptoVerify, type JsonWebKey } from "node:crypto";

/** Asymmetric algorithms a customer identity provider may publish. Shared secrets are rejected. */
const ALLOWED_ALGS = ["ES256", "RS256"] as const;
type AllowedAlg = (typeof ALLOWED_ALGS)[number];

const MAX_DOCUMENT_BYTES = 64 * 1024;

export type TokenClaims = {
  issuer: string;
  audience: string;
  expiresAtSec: number;
  subject: string;
  tenantId: string;
  nonce: string;
};

export type IdentityProvider = {
  issuer: string;
  audience: string;
  jwksUri: string;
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

/** Read the provider's discovery document. The signing keys stay at the provider. */
export async function discoverIdentityProvider(
  config: { issuer: string; audience: string },
  fetchImpl: typeof fetch = fetch,
): Promise<IdentityProvider> {
  const issuer = canonicalIssuer(config.issuer);
  if (config.audience.trim() === "") throw new TypeError("audience is required");
  const discovery = new URL(`${issuer}/.well-known/openid-configuration`);
  const document = await readJson(discovery, fetchImpl);
  if (document.issuer !== issuer) throw new TokenError();
  if (typeof document.jwks_uri !== "string") throw new TokenError();
  const jwksUri = assertSameOrigin(document.jwks_uri, issuer);
  const algorithms = document.id_token_signing_alg_values_supported;
  if (algorithms !== undefined) {
    if (!Array.isArray(algorithms) || algorithms.some((alg) => !isAllowedAlg(alg))) throw new TokenError();
  }
  return { issuer, audience: config.audience, jwksUri };
}

export async function verifyIdToken(
  token: string,
  provider: IdentityProvider,
  nowSec: number,
  fetchImpl: typeof fetch = fetch,
): Promise<TokenClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new TokenError();
  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  if (encodedHeader === undefined || encodedPayload === undefined || encodedSignature === undefined) throw new TokenError();
  const header = decodeJson(encodedHeader);
  const algorithm = header.alg;
  const kid = header.kid;
  if (!isAllowedAlg(algorithm) || typeof kid !== "string" || kid.trim() === "") throw new TokenError();
  const jwk = await signingKey(provider, kid, algorithm, fetchImpl);
  const signature = fromBase64url(encodedSignature);
  const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`);
  const key = createPublicKey({ key: jwk, format: "jwk" });
  let verified = false;
  try {
    verified =
      algorithm === "ES256"
        ? cryptoVerify("sha256", signingInput, { key, dsaEncoding: "ieee-p1363" }, signature)
        : cryptoVerify("sha256", signingInput, key, signature);
  } catch {
    throw new TokenError();
  }
  if (!verified) throw new TokenError();
  return readClaims(encodedPayload, provider, nowSec);
}

/** The tenant is the one in the verified session. A request field cannot replace it. */
export function bindTenant(sessionTenant: string, requestedTenant?: string): string {
  if (sessionTenant.trim() === "") throw new TypeError("tenant is required");
  if (requestedTenant !== undefined && requestedTenant !== sessionTenant) throw new TenantMismatchError();
  return sessionTenant;
}

async function signingKey(
  provider: IdentityProvider,
  kid: string,
  algorithm: AllowedAlg,
  fetchImpl: typeof fetch,
): Promise<JsonWebKey> {
  const document = await readJson(new URL(provider.jwksUri), fetchImpl);
  if (!Array.isArray(document.keys)) throw new TokenError();
  const match = document.keys.find((key) => isRecord(key) && key.kid === kid);
  if (!isRecord(match)) throw new TokenError();
  if (match.use !== undefined && match.use !== "sig") throw new TokenError();
  if (match.alg !== undefined && match.alg !== algorithm) throw new TokenError();
  if (algorithm === "ES256" && (match.kty !== "EC" || match.crv !== "P-256")) throw new TokenError();
  if (algorithm === "RS256" && match.kty !== "RSA") throw new TokenError();
  if (algorithm === "ES256") {
    if (typeof match.x !== "string" || typeof match.y !== "string") throw new TokenError();
    return { kty: "EC", crv: "P-256", x: match.x, y: match.y };
  }
  if (typeof match.n !== "string" || typeof match.e !== "string") throw new TokenError();
  return { kty: "RSA", n: match.n, e: match.e };
}

async function readJson(url: URL, fetchImpl: typeof fetch): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(5_000) });
  } catch {
    throw new TokenError();
  }
  if (!response.ok) throw new TokenError();
  const text = await response.text();
  if (text.length > MAX_DOCUMENT_BYTES) throw new TokenError();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new TokenError();
  }
  if (!isRecord(parsed)) throw new TokenError();
  return parsed;
}

function readClaims(payload: string, provider: IdentityProvider, nowSec: number): TokenClaims {
  const parsed = decodeJson(payload);
  const issuer = requiredString(parsed.iss);
  const subject = requiredString(parsed.sub);
  const tenantId = requiredString(parsed.tenant_id);
  const nonce = requiredString(parsed.nonce);
  const expiresAtSec = parsed.exp;
  if (issuer !== provider.issuer || !audienceMatches(parsed.aud, provider.audience)) throw new TokenError();
  if (!Number.isInteger(expiresAtSec) || (expiresAtSec as number) <= nowSec) throw new TokenError();
  if (typeof parsed.nbf === "number" && parsed.nbf > nowSec) throw new TokenError();
  if (nonce.length > 128) throw new TokenError();
  return { issuer, audience: provider.audience, expiresAtSec: expiresAtSec as number, subject, tenantId, nonce };
}

function audienceMatches(value: unknown, expected: string): boolean {
  if (typeof value === "string") return value === expected;
  return Array.isArray(value) && value.every((item) => typeof item === "string") && value.includes(expected);
}

function canonicalIssuer(value: string): string {
  const url = assertFetchable(value);
  const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  return `${url.origin}${path}`;
}

function assertSameOrigin(value: string, issuer: string): string {
  const url = assertFetchable(value);
  if (url.origin !== new URL(issuer).origin) throw new TokenError();
  return url.href;
}

function assertFetchable(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TokenError();
  }
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") throw new TokenError();
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol === "https:" || (url.protocol === "http:" && loopback)) return url;
  throw new TokenError();
}

function decodeJson(segment: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(fromBase64url(segment).toString("utf8")) as unknown;
    if (!isRecord(parsed)) throw new TokenError();
    return parsed;
  } catch (error) {
    if (error instanceof TokenError) throw error;
    throw new TokenError();
  }
}

function isAllowedAlg(value: unknown): value is AllowedAlg {
  return value === "ES256" || value === "RS256";
}

function requiredString(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") throw new TokenError();
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fromBase64url(value: string): Buffer {
  return Buffer.from(value, "base64url");
}
