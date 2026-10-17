# ADR 0011: Outbound webhooks

## Status

Accepted as the notification signature. No webhook endpoint is connected.

## Decision

A webhook is signed with a timestamp and an event id. The signature is HMAC-SHA256 over the event id, the time, and a SHA-256 of the body. The caller supplies a 32-byte key. A previous key still verifies, and a retired key does not.

A seen event id is a replay. A lost delivery retries the same event id. A timestamp more than five minutes from the caller clock is expired.

The destination must be on the allowlist. The match is exact. This check does not fetch the destination. The ticket adapter is unchanged.
