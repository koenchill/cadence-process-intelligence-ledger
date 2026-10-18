# ADR 0003: Realization

## Status

Accepted for Phase 5.

## Decision

A realization compares predicted and actual median, p95, and SLA attainment.

The prediction is the approved scenario’s modeled distribution. The actuals are the closed-case distribution of a later dataset, stamped with the same engine version. The row is append-only. A window must be declared, and it must not overlap an earlier cycle for that scenario. Adjacent cycles may touch.

The baseline holds only when two cycles are recorded and each one is inside the error band agreed in Phase 1. One cycle is not enough. There is no default band.

Cash and FTE stay unset. No labor or cost input is accepted.

Simulation, document extraction, and resource calendars stay deferred. A realization error is the reason to revisit them, and this record does not add them.
