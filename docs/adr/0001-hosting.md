# ADR 0001: Hosting

## Status

Accepted for Phase 3.

## Decision

The commercial host is Cloudflare: Workers, Queues, R2, and PostgreSQL through Hyperdrive.

Regions are eu and us. A tenant has no default region.

AWS is not added. A second cloud is not part of this platform.

## What this repository runs

No Cloudflare account is connected. CI does not provision Workers, Queues, R2, Hyperdrive, or PostgreSQL.

The tested substitutes are:

- SQLite remains the pilot database.
- `packages/jobs` is the worker contract: a lease, a fencing token, a dead-letter row, and one in-flight job per tenant (`sqlite-lease-v1`, `one-in-flight-per-tenant-v1`). The tenant comes from the job row.
- PostgreSQL row-level security is the SQL in `packages/db/src/canonical.ts`. It is not executed here.
- Restore remains the encrypted SQLite export. D1 Time Travel is still not claimed.
- A code rollback records the deploy id and does not reverse a contract migration.

## Consequences

Evidence bytes, salts, and review rows are copied. A recomputed analysis is a new row keyed by tenant, dataset, and engine version. It does not update a commitment.

Traces may carry a request id, a job id, a deploy id, a tenant id, and an engine version. Event content is not a trace attribute.
