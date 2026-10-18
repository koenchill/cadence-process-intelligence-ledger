# ADR 0006: Launch readiness

## Status

Accepted for Phase 8 as a record of what was and was not done.

## Decision

The planning workload was not executed. The sizing assumption remains one million events per monthly dataset, ten concurrent analyses, and fifty simultaneous users. CI times a caller-supplied queue step and a caller-supplied compute step separately. It does not claim those figures were run. A matching count does not mark the planning workload executed. The proposed latency and availability targets are not observed results.

No penetration test has been performed. The penetration test scope is named. No penetration test report is stored. No SOC 2 Type I report has been issued. Type II has not started. The SOC 2 control set is named in code. No observation period has started. No data processing agreement is signed, no security contact is named, and the subprocessor list is empty. Regions remain eu and us, chosen per tenant, with no default.

Cost figures are estimates, not an invoice. A tenant alert fires when storage, CPU seconds, connector calls, and attestations exceed that tenant’s budget. A platform alert fires on the sum. Equal to the budget does not alert.

The audit export keeps actor, tenant, action, object, result, time, and correlation id. Event content is not an audit field. Each named alert has an owner. An alert does not block access to a completed analysis. A legal hold refuses deletion.

Telemetry records named counts and durations: import rejections, event counts, analysis duration, query latency, review conflicts, commitment creation, wallet errors, verifier outcomes, candidate confirmation rate, and realization error. No metric collector is connected. Record content is not a metric label.

Written acceptance is this record. It does not certify the product.
