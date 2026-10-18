import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listAttestationChecks, recordAttestationCheck } from "../src/attestations.ts";
import { openDatabase } from "../src/store.ts";

test("attestation checks are append-only", () => {
  const dir = mkdtempSync(join(tmpdir(), "cadence-attest-"));
  const db = openDatabase(join(dir, "pilot.sqlite"));
  const commitmentId = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  recordAttestationCheck(db, {
    tenantId: "tenant-a",
    commitmentId,
    chainId: 31337,
    contractAddress: "0x1111111111111111111111111111111111111111",
    blockNumber: 4,
    result: "unverified",
    reason: "unconfirmed",
    checkedAt: "2026-02-01T00:00:00.000Z",
  });
  recordAttestationCheck(db, {
    tenantId: "tenant-a",
    commitmentId,
    chainId: 31337,
    contractAddress: "0x1111111111111111111111111111111111111111",
    blockNumber: 8,
    result: "verified",
    reason: "verified",
    checkedAt: "2026-02-01T00:10:00.000Z",
  });
  const checks = listAttestationChecks(db, "tenant-a", commitmentId);
  assert.equal(checks.length, 2);
  assert.equal(checks[0]?.reason, "unconfirmed");
  assert.equal(checks[1]?.result, "verified");
  db.close();
});
