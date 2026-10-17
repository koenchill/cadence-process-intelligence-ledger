# ADR 0004: Controlled action

## Status

Accepted for Phase 6.

## Decision

The ticket adapter is a ServiceNow change request.

No ServiceNow instance is connected. The adapter is supplied by the caller. This repository does not store a destination URL or a credential, and it does not fetch a customer-supplied address.

A retry does not create a second ticket. The idempotency key is stored with the tenant, the operation, and the request digest. The same key with the same digest returns the stored ticket. The same key with a different digest conflicts. Intent and the delivery record are the same action row.

Analysis, ticket, attestation, and realization stay separate states. Approving a scenario does not open a ticket. Dispatch does not write a realization or an attestation. The process owner authorizes the ticket. Source quality must already be accepted, and the payload carries the scenario reference, the analysis decision, a short context, and a link to private evidence. Raw records are not attached.

A rejected action is not dispatched. A failed or dispatched action can be compensated without a second create.
