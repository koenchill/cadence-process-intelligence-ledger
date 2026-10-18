import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { discoverIdentityProvider } from "@cadence/auth";
import { startLocalIdentityProvider } from "@cadence/auth/testing";
import { authorize, disableMember, grantRole, openSession } from "../src/access.ts";
import { openDatabase } from "../src/store.ts";

test("a disabled member loses access while the session is still unexpired", async () => {
  const idp = await startLocalIdentityProvider();
  const dir = mkdtempSync(join(tmpdir(), "cadence-access-"));
  const db = openDatabase(join(dir, "pilot.sqlite"));
  try {
    const provider = await discoverIdentityProvider({ issuer: idp.issuer, audience: idp.audience });
    grantRole(db, "tenant-a", "analyst-1", "analyst");
    grantRole(db, "tenant-a", "analyst-1", "reviewer");
    const nowMs = Date.parse("2026-10-17T12:00:00.000Z");
    const token = idp.sign({
      issuer: idp.issuer,
      audience: idp.audience,
      expiresAtSec: Math.floor(nowMs / 1000) + 3_600,
      subject: "analyst-1",
      tenantId: "tenant-a",
      nonce: "nonce-1",
    });
    const opened = await openSession(db, token, provider, nowMs);
    assert.equal(opened.ok, true);
    if (!opened.ok) return;
    assert.deepEqual(opened.roles, ["analyst", "reviewer"]);
    assert.equal((await authorize(db, opened.sessionId, nowMs + 60_000)).ok, true);
    const replayed = await openSession(db, token, provider, nowMs + 1_000);
    assert.equal(replayed.ok, false);
    if (replayed.ok) return;
    assert.equal(replayed.reason, "replayed");

    disableMember(db, "tenant-a", "analyst-1", new Date(nowMs + 120_000).toISOString());
    const denied = authorize(db, opened.sessionId, nowMs + 120_000);
    assert.equal(denied.ok, false);
    if (denied.ok) return;
    assert.equal(denied.reason, "disabled");
    assert.equal(authorize(db, opened.sessionId, nowMs + 120_000 + 5 * 60 * 1000).ok, false);
  } finally {
    db.close();
    await idp.close();
  }
});
