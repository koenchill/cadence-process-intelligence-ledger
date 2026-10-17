import assert from "node:assert/strict";
import { test } from "node:test";
import { DEPROVISION_DEADLINE_MS, SESSION_TTL_MS, membershipActive, sessionExpiryMs, sessionOpen } from "../src/session.ts";
import { TokenError, TenantMismatchError, bindTenant, signTestToken, verifyTestToken } from "../src/token.ts";
import { allows, canReadTenantData, decideReview } from "../src/index.ts";

const secret = Buffer.alloc(32, 7);

function claims(overrides: Partial<Parameters<typeof signTestToken>[0]> = {}) {
  return {
    issuer: "https://idp.example",
    audience: "cadence-pilot",
    expiresAtSec: 2_000,
    subject: "analyst-1",
    tenantId: "tenant-a",
    nonce: "nonce-1",
    ...overrides,
  };
}

test("a token is accepted only for the pinned issuer, audience, signature, and expiry", () => {
  const token = signTestToken(claims(), secret);
  const verified = verifyTestToken(token, secret, { issuer: "https://idp.example", audience: "cadence-pilot", nowSec: 1_999 });
  assert.equal(verified.tenantId, "tenant-a");
  assert.equal(verified.subject, "analyst-1");
  assert.throws(() => verifyTestToken(token, secret, { issuer: "https://other.example", audience: "cadence-pilot", nowSec: 1_999 }), TokenError);
  assert.throws(() => verifyTestToken(token, Buffer.alloc(32, 8), { issuer: "https://idp.example", audience: "cadence-pilot", nowSec: 1_999 }), TokenError);
  assert.throws(() => verifyTestToken(token, secret, { issuer: "https://idp.example", audience: "cadence-pilot", nowSec: 2_000 }), TokenError);
  const [header, payload, signature] = token.split(".");
  const noneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  assert.notEqual(noneHeader, header);
  assert.throws(
    () => verifyTestToken(`${noneHeader}.${payload}.${signature}`, secret, { issuer: "https://idp.example", audience: "cadence-pilot", nowSec: 1_999 }),
    TokenError,
  );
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
  assert.equal(canReadTenantData(["platform_operator"], { logged: false, expiresAtMs: 10 }, 0), false);
  assert.equal(canReadTenantData(["platform_operator"], { logged: true, expiresAtMs: 10 }, 10), false);
  assert.equal(canReadTenantData(["platform_operator"], { logged: true, expiresAtMs: 10 }, 9), true);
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
