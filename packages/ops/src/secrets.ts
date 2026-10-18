import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const PRIVATE_KEY = /-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----/;
const AWS_ACCESS_KEY = /AKIA[0-9A-Z]{16}/;
const NPM_TOKEN = /npm_[A-Za-z0-9]{36}/;

const SKIP = new Set(["node_modules", ".git"]);

export type SecretFinding = { path: string; id: "private_key_block" | "aws_access_key" | "npm_token" };

/** A private-key block, an AWS access key id, or an npm token. Hex digests are not secrets. */
export function scanText(path: string, text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  if (PRIVATE_KEY.test(text)) findings.push({ path, id: "private_key_block" });
  if (AWS_ACCESS_KEY.test(text)) findings.push({ path, id: "aws_access_key" });
  if (NPM_TOKEN.test(text)) findings.push({ path, id: "npm_token" });
  return findings;
}

export function scanTree(root: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  walk(root, root, findings);
  return findings;
}

function walk(root: string, directory: string, findings: SecretFinding[]): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.isSymbolicLink()) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(root, path, findings);
      continue;
    }
    if (!entry.isFile()) continue;
    if (statSync(path).size > 2_000_000) continue;
    findings.push(...scanText(relative(root, path), readFileSync(path, "utf8")));
  }
}
