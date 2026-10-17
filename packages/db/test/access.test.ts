import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { signTestToken } from "@cadence/auth";
import { authorize, disableMember, grantRole, openSession } from "../src/access.ts";
import { openDatabase } from "../src/store.ts";

const secret = Buffer.alloc(32, 9);
const issuer = "https://idp.example";
const audience = "cadence-pilot";

test("a disabled member loses access while the session is still unexpired", () => {
  const dir = mkdtempSync(join(tmpdir(), "cadence-access-"));
  const db = openDatabase(join(dir, "pilot.sqlite"));
  grantRole(db, "tenant-a", "analyst-1", "analyst");
  grantRole(db, "tenant-a", "analyst-1", "reviewer");
  const nowMs = Date.parse("2026-10-17T12:00:00.000Z");
  const token = signTestToken(
    {
      issuer,
      audience,
      expiresAtSec: Math.floor(nowMs / 1000) + 3_600,
      subject: "analyst-1",
      tenantId: "tenant-a",
      nonce: "nonce-1",
    },
    secret,
  );
  const opened = openSession(db, token, secret, { issuer, audience, nowMs });
  assert.equal(opened.ok, true);
  if (!opened.ok) return;
  assert.deepEqual(opened.roles, ["analyst", "reviewer"]);
  assert.equal(authorize(db, opened.sessionId, nowMs + 60_000).ok, true);
  assert.equal(openSession(db, token, secret, { issuer, audience, nowMs: nowMs + 1_000 }).ok, false);

  disableMember(db, "tenant-a", "analyst-1", new Date(nowMs + 120_000).toISOString());
  const denied = authorize(db, opened.sessionId, nowMs + 120_000);
  assert.equal(denied.ok, false);
  if (denied.ok) return;
  assert.equal(denied.reason, "disabled");
  assert.equal(authorize(db, opened.sessionId, nowMs + 120_000 + 5 * 60 * 1000).ok, false);
  db.close();
});
