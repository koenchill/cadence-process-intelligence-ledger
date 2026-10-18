import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvidence, digestCanonical } from "../src/snapshot.ts";
import type { EvidenceInput } from "../src/snapshot.ts";

const GOLDEN_CANONICAL =
  '{"calendar":{"kind":"24x7"},"cases":[{"adopted":true,"case_id":"A","cycle_ms":21600000,"modeled_cycle_ms":7200000},{"adopted":false,"case_id":"B","cycle_ms":7200000,"modeled_cycle_ms":3600000}],"censoring_policy":"start-cohort-p99-v1","created_at":"2026-01-31T12:00:00.000Z","dataset_digest":"abababababababababababababababababababababababababababababababab","engine_version":"1.0.0","review":{"self_review":true,"state":"approved"},"salt":"1111111111111111111111111111111111111111111111111111111111111111","scenario":{"activity":"Approve","adoption":1,"execution_reduction":0,"hash":"sha256-uint64-v1","seed":"primary","waiting_reduction":1},"schema_id":"process-evidence/1"}';
const GOLDEN_DIGEST = "adf5c3a96558b93dd5e9b0a5552faeb7a9bea09a0e3d1af93b9d605f62e833de";

function input(overrides: Partial<EvidenceInput> = {}): EvidenceInput {
  return {
    engineVersion: "1.0.0",
    datasetDigest: "ab".repeat(32),
    calendar: { kind: "24x7" },
    scenario: {
      activity: "Approve",
      adoption: 1,
      waitingReduction: 1,
      executionReduction: 0,
      seed: "primary",
      hash: "sha256-uint64-v1",
    },
    cases: [
      { caseId: "B", cycleMs: 7_200_000, modeledCycleMs: 3_600_000, adopted: false },
      { caseId: "A", cycleMs: 21_600_000, modeledCycleMs: 7_200_000, adopted: true },
    ],
    review: { state: "approved", selfReview: true },
    createdAt: "2026-01-31T12:00:00.000Z",
    saltHex: "11".repeat(32),
    ...overrides,
  };
}

test("the sample snapshot has a frozen canonical digest", () => {
  const evidence = buildEvidence(input());
  assert.equal(evidence.canonical, GOLDEN_CANONICAL);
  assert.equal(evidence.digest, GOLDEN_DIGEST);
  assert.equal(digestCanonical(GOLDEN_CANONICAL), GOLDEN_DIGEST);
});

test("calendar field order does not change the digest", () => {
  const first = buildEvidence(
    input({
      calendar: {
        kind: "business",
        timeZone: "America/New_York",
        workingDays: [5, 1, 1],
        startMinute: 9 * 60,
        endMinute: 17 * 60,
        holidays: ["2026-01-05", "2026-01-01"],
      },
    }),
  );
  const second = buildEvidence(
    input({
      calendar: {
        kind: "business",
        holidays: ["2026-01-01", "2026-01-05"],
        endMinute: 17 * 60,
        startMinute: 9 * 60,
        workingDays: [1, 5],
        timeZone: "America/New_York",
      },
    }),
  );
  assert.equal(first.digest, second.digest);
});
