# ADR 0002: First connector

## Status

Accepted for Phase 4.

## Decision

The first connector is read-only ServiceNow request workflows.

No ServiceNow instance is connected. This repository stores no credential, base URL, or customer secret. Tests pass fixture state changes into the mapping.

Case keys use sha256-case-key-v1. The caller supplies a 32-byte tenant key. The raw ticket number is not written on the canonical event. A new key produces a new hash and belongs to a new run.

## Reconciliation

Each run counts accepted, excluded, duplicate, and correction changes. A repeated source event id and version is a duplicate. A higher version of a stored event is a correction. The cursor read includes a bounded overlap, and the returned cursor is the high watermark of that read. The caller stores it after the run is persisted.

The source owner signs the counts before publication. Drift pauses publication, not ingestion. An unmapped state or a completion with no start quarantines the case. A new, removed, or renamed field is an alert for the integration admin.

Events are ordered by source version before they are counted. An older version that arrives after a stored newer version is a duplicate. It does not replace the newer version.
