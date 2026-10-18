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

## Topology

![Cadence workflow. An event log passes through ingestion, deterministic analytics, and one review. The digest then supports one ticket and a read-only contract check. A later dataset is compared with the approved scenario.](docs/workflow.svg)

The ticket is a ServiceNow change-request shape, and the contract check reads an allowlisted bytecode hash. No ServiceNow instance is connected, and no contract is deployed. Source records stay in the tenant store. Only the digest is offered to the verifier. The approved scenario and a later dataset meet in the realization step.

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
npm run walkthrough
npm run typecheck
```

`npm test` runs every `*.test.ts` file under `packages` and `apps`, then the walkthrough. `npm run walkthrough` runs that path by itself. It imports one small event log, rejects a blank case id, computes the baseline and the per-case scenario, denies a self-review, freezes an evidence digest, opens one ticket and returns the same id on retry, and compares two later windows. It prints those counts and exits non-zero if a step fails. It does not start a server or call ServiceNow.

Continuous integration on `main` and `dev` also runs the production dependency gate, the secret scan, and a CycloneDX SBOM before the tests.
