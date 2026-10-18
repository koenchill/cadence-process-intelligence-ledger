import { parentPort, workerData } from "node:worker_threads";
import { ENGINE_VERSION } from "@cadence/domain";
import { LIMITS } from "../src/limits.ts";
import { createStore, openDatabase, type CreateDatasetInput } from "../src/store.ts";

const data = workerData as { dbPath: string; name: string };
const db = openDatabase(data.dbPath);
const store = createStore(db, { ...LIMITS, maxDatasetsPerOwner: 1 });
const input: CreateDatasetInput = {
    tenantId: "tenant-a",
    ownerId: "owner-a",
  actorId: "owner-a",
  name: data.name,
  windowStart: "2026-01-01T00:00:00.000Z",
  windowEnd: "2026-01-31T00:00:00.000Z",
  calendar: { kind: "24x7" },
  events: [],
  uploadedBytes: 1,
  engineVersion: ENGINE_VERSION,
  createdAt: "2026-01-31T12:00:00.000Z",
};
const result = store.create(input);
db.close();
parentPort?.postMessage({ ok: result.ok, reason: result.ok ? null : result.reason });
