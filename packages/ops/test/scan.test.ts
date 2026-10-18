import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { DEPENDENCY_SCAN, productionHighFindings, scanText, scanTree } from "../src/index.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("a production high finding fails and a ganache finding does not", () => {
  const adr = readFileSync(join(root, "docs/adr/0009-scanning.md"), "utf8");
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.equal(adr.includes("Production high and critical findings fail the job."), true);
  assert.equal(adr.includes("Development findings do not fail the job."), true);
  assert.equal(adr.includes("Ganache findings were not patched."), true);
  assert.equal(adr.includes("No container image is scanned."), true);
  assert.equal(adr.includes("The security contact is unset."), true);
  assert.equal(adr.includes("No patch clock is running."), true);
  assert.equal(adr.includes("The root package version is 0.0.0."), true);
  assert.equal(adr.includes("A missing version is a range, and the SBOM rejects a range."), true);
  assert.equal(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version, "0.0.0");
  assert.equal(ci.includes("node --experimental-strip-types scripts/audit-production.ts"), true);
  assert.equal(ci.includes("node --experimental-strip-types scripts/scan-secrets.ts"), true);
  assert.equal(ci.includes("npm sbom --sbom-format cyclonedx"), true);
  assert.equal(DEPENDENCY_SCAN.securityContact, "unset");
  assert.equal(DEPENDENCY_SCAN.containers, "not_used");
  assert.equal(DEPENDENCY_SCAN.patchClock, "not_running");
  const packages = { "node_modules/ganache": { dev: true }, "node_modules/viem": {} };
  assert.deepEqual(
    productionHighFindings(
      { vulnerabilities: { "sha.js": { severity: "critical", nodes: ["node_modules/ganache/node_modules/sha.js"] } } },
      packages,
    ),
    [],
  );
  assert.deepEqual(
    productionHighFindings({ vulnerabilities: { viem: { severity: "high", nodes: ["node_modules/viem"] } } }, packages),
    [{ name: "viem", node: "node_modules/viem", severity: "high" }],
  );
  assert.equal(productionHighFindings({ vulnerabilities: { lost: { severity: "critical" } } }, packages).length, 1);
  const header = ["-----BEGIN ", "PRIVATE KEY-----"].join("");
  const accessKey = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
  assert.equal(scanText("fixture", header)[0]?.id, "private_key_block");
  assert.equal(scanText("fixture", accessKey)[0]?.id, "aws_access_key");
  assert.equal(scanText("fixture", "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80").length, 0);
  assert.deepEqual(scanTree(root), []);
});
