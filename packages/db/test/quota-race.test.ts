import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { openDatabase } from "../src/store.ts";

test("two concurrent creates at the dataset limit allow exactly one", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cadence-quota-"));
  const dbPath = join(dir, "pilot.sqlite");
  const setup = openDatabase(dbPath);
  setup.close();

  const results = await Promise.all([
    runCreate(dbPath, "first"),
    runCreate(dbPath, "second"),
  ]);
  const succeeded = results.filter((result) => result.ok);
  const rejected = results.filter((result) => !result.ok);
  assert.equal(succeeded.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0]?.reason, "quota_exceeded");
});

function runCreate(dbPath: string, name: string): Promise<{ ok: boolean; reason: string | null }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./quota-worker.ts", import.meta.url), {
      execArgv: ["--experimental-strip-types"],
      workerData: { dbPath, name },
    });
    worker.once("message", resolve);
    worker.once("error", reject);
  });
}
