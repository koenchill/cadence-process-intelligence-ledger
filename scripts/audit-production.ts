import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { productionHighFindings } from "../packages/ops/src/audit.ts";

const audit =
  process.platform === "win32"
    ? spawnSync("cmd.exe", ["/d", "/s", "/c", "npm audit --json"], { encoding: "utf8" })
    : spawnSync("npm", ["audit", "--json"], { encoding: "utf8" });
const raw = audit.stdout ?? "";
const start = raw.indexOf("{");
if (start < 0) {
  process.stderr.write(audit.stderr ?? audit.error?.message ?? "npm audit produced no report\n");
  process.exit(1);
}
const report = JSON.parse(raw.slice(start)) as {
  vulnerabilities: Record<string, { severity: string; nodes?: string[] }>;
};
const lock = JSON.parse(readFileSync("package-lock.json", "utf8")) as {
  packages: Record<string, { dev?: boolean }>;
};
const findings = productionHighFindings(report, lock.packages);
if (findings.length > 0) {
  for (const finding of findings) process.stderr.write(`${finding.severity} ${finding.name} ${finding.node}\n`);
  process.exit(1);
}
