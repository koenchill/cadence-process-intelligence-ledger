# ADR 0012: Wallet binding

## Status

Accepted as the identity binding. No customer wallet is connected.

## Decision

A reviewer wallet is bound by a signed challenge and a tenant-admin approval. The challenge binds the tenant, the subject, and a nonce. The signature is checked against the claimed address. The approver must already hold member management. The address is not an approver.

Wallet possession alone grants no role. A bound address does not become a reviewer.

Offboarding opens a signer-migration task. No contract transaction is sent. Contract roles stay immutable, so the task is a record for a later migration. The public Hardhat key used in the test is not a production signer.
