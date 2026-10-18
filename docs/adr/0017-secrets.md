# ADR 0017: Expired secrets

## Status

Accepted as the expired-secret failure check. No secret store is connected.

## Decision

An expired secret reference is refused. The caller passes an id and an expiry. The secret value is not an argument. Equal to the expiry is expired. A reference that is still inside its window may be used.

This check does not read or store a credential.
