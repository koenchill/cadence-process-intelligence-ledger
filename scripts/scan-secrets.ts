import { scanTree } from "../packages/ops/src/secrets.ts";

const findings = scanTree(process.cwd());
if (findings.length > 0) {
  for (const finding of findings) process.stderr.write(`${finding.id} ${finding.path}\n`);
  process.exit(1);
}
