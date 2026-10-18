import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const REQUIRED = [
  "ingestion",
  "deterministic analytics",
  "reviewed scenarios",
  "contract attestations",
  "Spoofing",
  "Tampering",
  "Repudiation",
  "Information disclosure",
  "Denial of service",
  "Elevation of privilege",
  "tenant/owner ID tampering",
  "malicious CSV content",
  "oversized or slow imports",
  "forged wallet receipts",
  "fake contract addresses",
  "malicious browser extensions",
  "digest replay across deployments",
];

test("the STRIDE model covers the four boundaries and the required threats", () => {
  const path = join(dirname(fileURLToPath(import.meta.url)), "../../../docs/stride.md");
  const model = readFileSync(path, "utf8");
  for (const phrase of REQUIRED) assert.equal(model.includes(phrase), true, phrase);
});
