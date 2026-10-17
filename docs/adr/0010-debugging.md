# ADR 0010: Diagnostic access

## Status

Accepted as the debugging row. Containers stay unused.

## Decision

A diagnostic grant lasts fifteen minutes. That is the same bound as a server session. A longer grant does not open. The grant must be logged. A platform operator without that grant cannot read tenant data.

A reproduction fixture keeps the request, job, and deploy ids. Those are the same ids a trace may carry. The fixture stores event and rejection counts and a diagnostic code. Event content is not a fixture field.

No log collector is connected.
