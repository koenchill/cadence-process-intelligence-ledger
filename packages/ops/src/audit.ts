/** Production high and critical findings fail CI. Development findings are reported by npm and do not. */
export const DEPENDENCY_SCAN = {
  production: "fail_on_high",
  development: "reported_not_failing",
  containers: "not_used",
  securityContact: "unset",
  patchClock: "not_running",
} as const;

export type AuditReport = {
  vulnerabilities: Readonly<Record<string, { severity: string; nodes?: readonly string[] }>>;
};

export type ProductionFinding = { name: string; node: string; severity: "high" | "critical" };

export function productionHighFindings(
  report: AuditReport,
  packages: Readonly<Record<string, { dev?: boolean }>>,
): ProductionFinding[] {
  const findings: ProductionFinding[] = [];
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    if (entry.severity !== "high" && entry.severity !== "critical") continue;
    const nodes = entry.nodes ?? [];
    if (nodes.length === 0) {
      findings.push({ name, node: "", severity: entry.severity });
      continue;
    }
    for (const node of nodes) {
      if (!isDevelopmentNode(node, packages)) findings.push({ name, node, severity: entry.severity });
    }
  }
  return findings;
}

function isDevelopmentNode(node: string, packages: Readonly<Record<string, { dev?: boolean }>>): boolean {
  let path = node;
  while (path.length > 0) {
    if (packages[path]?.dev === true) return true;
    const nested = path.lastIndexOf("/node_modules/");
    if (nested <= 0) return false;
    path = path.slice(0, nested);
  }
  return false;
}
