# Cadence

A process owner changes how work moves, then has to answer two questions: did cycle time actually change, and which analysis and decision produced that claim?

Cadence is a process-intelligence pilot for that answer. It reads an event log, computes a deterministic baseline and a per-case scenario, records one independent review, and keeps any later ticket or chain digest tied to that review. Source records stay with the tenant. The number that leaves the building is a digest of the accepted evidence, not the cases themselves.

## The problem

Cycle-time claims usually fail in one of four places.

The event log is mixed. Open cases, late corrections, and a night or a holiday are counted as if they were completed work on a 24-hour clock. Two people cannot reproduce the same median from the same file.

The scenario is a single average. It does not say which cases would adopt the change, which wait is on the critical path, or how wide an error band the owner already agreed to accept.

The same person proposes the change and approves it. There is no frozen snapshot of the inputs, so a later edit can silently replace the evidence behind a decision.

The claim is written back to the system of record, or published, before anyone has accepted the source. A retry then opens a second ticket, or a browser receipt is treated as proof that a contract stored the digest.

## What the pilot does

Work crosses four boundaries, in order. Each one consumes the previous result and does not rewrite it.

```mermaid
flowchart TB
  LOG["Event log<br/>case · activity · interval"]

  subgraph B1["1 · Ingestion"]
    direction LR
    CHECK["Window, timezone,<br/>and interval checks"]
    ORDER["Source-version order<br/>correction or duplicate"]
    CHECK --> ORDER
  end

  subgraph B2["2 · Deterministic analytics"]
    direction LR
    CAL["Stated calendar<br/>closed cases only"]
    BASE["Baseline<br/>cycle, wait, rework, variants"]
    SCENE["Per-case scenario<br/>adoption and critical path"]
    CAL --> BASE --> SCENE
  end

  subgraph B3["3 · Reviewed scenarios"]
    direction LR
    ONE["One decision<br/>reviewer is not the proposer"]
    DIGEST["Canonical digest<br/>engine version and salt"]
    ONE --> DIGEST
  end

  subgraph B4["4 · Checked outcomes"]
    direction LR
    TICKET["One ticket<br/>same id on retry"]
    VERIFY["Allowlisted contract<br/>digest check, read only"]
  end

  NEXT["Later dataset"]
  REAL["Realization<br/>two windows inside the agreed band"]

  LOG --> CHECK
  ORDER --> CAL
  SCENE --> ONE
  DIGEST --> TICKET
  DIGEST --> VERIFY
  SCENE --> REAL
  NEXT --> REAL

  classDef ingest fill:#e7f0fa,stroke:#24598a,color:#16324d
  classDef math fill:#e6f5ee,stroke:#1f6b45,color:#143628
  classDef review fill:#f8f3e6,stroke:#8a6230,color:#3e2e14
  classDef out fill:#f8eaf0,stroke:#8a3a58,color:#3e1826
  classDef plain fill:#f7f7f5,stroke:#5c6570,color:#1f2428

  class CHECK,ORDER ingest
  class CAL,BASE,SCENE math
  class ONE,DIGEST review
  class TICKET,VERIFY out
  class LOG,NEXT,REAL plain
```

The ticket is a ServiceNow change-request shape, and the contract check reads an allowlisted bytecode hash. No ServiceNow instance is connected, and no contract is deployed. Source records stay in the tenant store. Only the digest is offered to the verifier.

**Ingestion.** A tenant supplies cases, activities, and time intervals. The import rejects a malformed interval, a missing timezone, and an event outside the declared window, and it counts each reason. Events are ordered by source version. A newer version is a correction. An older version that arrives later is a duplicate and does not replace the stored row. Another tenant's rows are not readable.

**Deterministic analytics.** Closed cases produce a baseline: cycle time, waiting, rework, and variants, on a stated calendar. The calendar is either around the clock or business hours with a timezone, working days, and holidays. A scenario then recomputes each closed case under a stated adoption share and a critical-path reduction. The engine version is stamped on the result. Cash and full-time-equivalent savings stay unset. There is no model call on this path.

**Reviewed scenarios.** One reviewer, distinct from the proposer, accepts or rejects the scenario. The decision is stored once. The evidence snapshot is canonical, so field order does not change its digest. A second decision does not replace the first. A reviewer cannot approve a scenario they prepared.

**Checked outcomes.** After source quality is accepted, a process owner may request one ticket. A retry returns that same ticket. The ticket is a ServiceNow change-request shape; no ServiceNow instance is connected. Separately, a tenant may opt in to having the evidence digest checked against an allowlisted contract. The verifier reads chain id, bytecode, digest, and the decision log. It does not send a transaction. Source records, case identifiers, and metrics stay off chain.

A later dataset can be compared with the approved prediction. The comparison records median, 95th percentile, and SLA attainment, and the error against the band agreed at review. The baseline holds only when two non-overlapping observation windows are each inside that band. One window is not enough. There is no default band.

## What this repository runs

Node 24 and npm workspaces. The domain math, the evidence digest, the SQLite stores, and the local contract tests run here. PostgreSQL row-level security is recorded as SQL and is not executed. The commercial host on record is Cloudflare, with a tenant region of `eu` or `us` and no default. No Cloudflare account is connected.

Published sample figures in the plan are reference constants. The sample event log is not in this repository, so those figures are not engine output.

Sepolia is the named test network. OP Mainnet is the recorded production network, with customer-held custody. No contract is deployed. The planning workload, a penetration test, and a SOC 2 report are named and have not been run. A matching workload count does not mark the run executed.

Simulation, document extraction, and resource calendars stay deferred until a realization error is the reason to add them.

## Layout

| Path | Role |
| --- | --- |
| `packages/domain` | Import validation, calendar, baseline, scenario, and realization |
| `packages/evidence` | Canonical snapshot, digest, and encrypted salt |
| `packages/db` | SQLite datasets, reviews, commitments, and migrations |
| `packages/auth` | Roles, sessions, and tenant checks |
| `packages/connector` | Read-only source mapping, case keys, and drift counts |
| `packages/jobs` | Leases, dead letters, and per-job ceilings |
| `packages/outbox` | One ticket action and signed webhook checks |
| `packages/chain` | Local `ProcessEvidence` contract and read-only verifier |
| `packages/ops` | Workload, cost, audit export, and assurance records |
| `apps/pilot` | Response headers, content security policy, and rate limits |
| `docs/adr` | Decisions, including what was deliberately not connected |
| `docs/openapi.json` | Path and error contract. No HTTP server is connected |

## Check the pilot

```bash
npm ci
npm test
npm run typecheck
```

`npm test` runs every `*.test.ts` file under `packages` and `apps` with Node's test runner. Continuous integration on `main` and `dev` also runs the production dependency gate, the secret scan, and a CycloneDX SBOM before the tests.
