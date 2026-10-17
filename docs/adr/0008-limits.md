# ADR 0008: Tenant and connector limits

## Status

Accepted as the rate-limit row after the per-owner windows.

## Decision

No gateway is connected. The pilot process keeps the per-owner windows and adds one shared window per tenant. The tenant cap is four times the owner cap. A denial does not consume the other bucket. Retry-After is the remaining whole seconds in that window.

The connector budget is 60 calls per tenant per 60 seconds. It does not choose a destination. It does not call ServiceNow. A different tenant has its own budget.
