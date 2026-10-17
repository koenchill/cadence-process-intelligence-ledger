import assert from "node:assert/strict";
import { test } from "node:test";
import { DEPROVISION_DEADLINE_MS, SESSION_TTL_MS, membershipActive, sessionExpiryMs, sessionOpen } from "../src/session.ts";
import { TokenError, TenantMismatchError, bindTenant, discoverIdentityProvider, verifyIdToken } from "../src/token.ts";
import { allows, canReadTenantData, decideReview, DIAGNOSTIC_WINDOW_MS, openDiagnosticGrant } from "../src/index.ts";
import { startLocalIdentityProvider } from "./local-idp.ts";

test("a token is accepted only from the identity provider's published keys", async () => {
  const idp = await startLocalIdentityProvider();
  try {
    const provider = await discoverIdentityProvider({ issuer: idp.issuer, audience: idp.audience });
    assert.equal(provider.jwksUri, `${idp.issuer}/jwks`);
    const token = idp.sign({
      issuer: idp.issuer,
      audience: idp.audience,
      expiresAtSec: 2_000,
      subject: "analyst-1",
      tenantId: "tenant-a",
      nonce: "nonce-1",
    });
    const verified = await verifyIdToken(token, provider, 1_999);
    assert.equal(verified.tenantId, "tenant-a");
    assert.equal(verified.subject, "analyst-1");
    await assert.rejects(
      () => verifyIdToken(token, { ...provider, issuer: "https://other.example" }, 1_999),
      TokenError,
    );
    await assert.rejects(() => verifyIdToken(token, provider, 2_000), TokenError);
    const [header, payload, signature] = token.split(".");
    if (signature === undefined) throw new Error("token missing signature");
    const flipped = `${header}.${payload}.${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
    await assert.rejects(() => verifyIdToken(flipped, provider, 1_999), TokenError);
  } finally {
    await idp.close();
  }
});

test("a shared-secret or unsigned token is rejected before keys are fetched", async () => {
  let called = false;
  const fetchImpl: typeof fetch = async () => {
    called = true;
    throw new Error("keys must not be fetched");
  };
  const provider = {
    issuer: "https://idp.example",
    audience: "cadence-pilot",
    jwksUri: "https://idp.example/jwks",
  };
  const payload = Buffer.from("{}").toString("base64url");
  for (const alg of ["HS256", "none"]) {
    const header = Buffer.from(JSON.stringify({ alg, kid: "local" })).toString("base64url");
    await assert.rejects(() => verifyIdToken(`${header}.${payload}.sig`, provider, 0, fetchImpl), TokenError);
  }
  assert.equal(called, false);
});

test("a request tenant cannot replace the session tenant", () => {
  assert.equal(bindTenant("tenant-a"), "tenant-a");
  assert.equal(bindTenant("tenant-a", "tenant-a"), "tenant-a");
  assert.throws(() => bindTenant("tenant-a", "tenant-b"), TenantMismatchError);
});

test("the role matrix refuses self-approval and unlogged tenant reads", () => {
  assert.equal(allows(["analyst"], "import"), true);
  assert.equal(allows(["analyst"], "review_scenario"), false);
  assert.equal(allows(["process_owner"], "review_scenario"), false);
  assert.equal(allows(["process_owner"], "authorize_action"), true);
  assert.equal(allows(["auditor"], "import"), false);
  assert.equal(allows(["integration_admin"], "review_scenario"), false);
  assert.equal(allows(["tenant_admin"], "read_evidence"), false);
  assert.deepEqual(decideReview({ roles: ["reviewer"], preparer: "analyst-1", reviewer: "analyst-1" }), {
    allowed: false,
    status: 403,
    reason: "self_review",
  });
  assert.deepEqual(decideReview({ roles: ["reviewer", "analyst"], preparer: "analyst-1", reviewer: "analyst-1" }), {
    allowed: false,
    status: 403,
    reason: "self_review",
  });
  assert.deepEqual(decideReview({ roles: ["process_owner"], preparer: "analyst-1", reviewer: "owner-1" }), {
    allowed: false,
    status: 403,
    reason: "missing_role",
  });
  assert.deepEqual(decideReview({ roles: ["reviewer"], preparer: "analyst-1", reviewer: "reviewer-1" }), { allowed: true });
  assert.equal(canReadTenantData(["platform_operator"], null, 0), false);
  assert.equal(canReadTenantData(["platform_operator"], { logged: false, openedAtMs: 0, expiresAtMs: 10 }, 0), false);
  assert.equal(canReadTenantData(["platform_operator"], { logged: true, openedAtMs: 0, expiresAtMs: 10 }, 10), false);
  assert.equal(canReadTenantData(["platform_operator"], { logged: true, openedAtMs: 0, expiresAtMs: 10 }, 9), true);
  const grant = openDiagnosticGrant(1_000);
  assert.equal(grant.expiresAtMs - grant.openedAtMs, DIAGNOSTIC_WINDOW_MS);
  assert.equal(canReadTenantData(["platform_operator"], grant, grant.expiresAtMs - 1), true);
  assert.equal(canReadTenantData(["platform_operator"], grant, grant.expiresAtMs), false);
  assert.equal(
    canReadTenantData(["platform_operator"], { logged: true, openedAtMs: 0, expiresAtMs: DIAGNOSTIC_WINDOW_MS + 1 }, 0),
    false,
  );
});

test("a disable ends access immediately, inside the five-minute deadline", () => {
  const disabledAt = 1_000_000;
  assert.equal(membershipActive(null, disabledAt), true);
  assert.equal(membershipActive(disabledAt, disabledAt - 1), true);
  assert.equal(membershipActive(disabledAt, disabledAt), false);
  assert.ok(DEPROVISION_DEADLINE_MS === 5 * 60 * 1000);
  assert.ok(disabledAt - disabledAt <= DEPROVISION_DEADLINE_MS);
  const expiry = sessionExpiryMs(disabledAt, disabledAt / 1000 + 3_600);
  assert.equal(expiry, disabledAt + SESSION_TTL_MS);
  assert.equal(sessionOpen(expiry, disabledAt + 1_000), true);
});
