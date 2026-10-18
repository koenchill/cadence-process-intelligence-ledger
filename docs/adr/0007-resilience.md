# ADR 0007: Dependency circuit

## Status

Accepted as the Phase 4 resilience check that was not in the connector mapping.

## Decision

A dependency call waits at most five seconds. That is the same bound as identity-provider discovery. Five consecutive failures open the circuit. A timeout counts as a failure. The next probe waits thirty seconds, and only one probe runs. A successful probe closes the circuit. A failed probe opens it again.

No external system is called by this check. The caller stores the state and supplies the clock. The retry budget inside one run is unchanged.
