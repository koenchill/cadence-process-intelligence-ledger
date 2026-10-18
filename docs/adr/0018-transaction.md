# ADR 0018: Transaction boundary

## Status

Accepted as the transaction row. No database connection is opened by this check.

## Decision

A database transaction cannot stay open across an HTTP call. A database transaction cannot stay open across a wallet call. An external call cannot stay open across a database transaction. Work inside one transaction may continue.

A serialization failure may be retried three times. The fourth attempt stops. The check does not open a connection.
