# ADR 0014: Ticket acknowledgement

## Status

Accepted as the remainder of the action lifecycle. No ServiceNow instance is connected.

## Decision

A stored action begins at submitted. A draft is not written. After dispatch, the ticket can be acknowledged and then completed. Acknowledgement does not create a ticket. Completion does not create a ticket. Repeating either step keeps the same ticket id.

Completion is refused until the ticket has been acknowledged. Analysis, attestation, and realization stay separate states.
