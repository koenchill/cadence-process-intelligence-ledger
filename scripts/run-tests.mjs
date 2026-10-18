import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === "node_modules") continue;
    if (statSync(path).isDirectory()) walk(path, files);
    else if (name.endsWith(".test.ts")) files.push(path);
  }
  return files;
}

const files = ["packages", "apps"].filter((dir) => existsSync(dir)).flatMap((dir) => walk(dir));
if (files.length === 0) {
  console.error("no test files found");
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ["--experimental-strip-types", "--test", ...files],
  { stdio: "inherit" },
);
if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1);

const walkthrough = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/walkthrough.ts"], {
  stdio: "inherit",
});
process.exit(walkthrough.status ?? 1);
