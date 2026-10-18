# STRIDE model

This is the pilot threat model for the four trust boundaries: ingestion, deterministic analytics, reviewed scenarios, and contract attestations. It records the controls that exist in this repository and the risks that stay open until a later phase. It is not a penetration test.

Identity is still a caller-supplied owner id. Server-derived sessions arrive with tenancy. Until then, every query and rate-limit bucket trusts the owner id its caller passes.

## Boundaries

| Boundary | What crosses it | What must not cross it |
| --- | --- | --- |
| Ingestion | A named owner's event log, within the upload ceilings | Another owner's rows, or an unbounded body |
| Deterministic analytics | Normalized events and a calendar | A model call, or a change to a reviewed digest |
| Reviewed scenarios | One owner decision and the evidence snapshot | A second decision, or a browser-claimed chain result |
| Contract attestations | A digest and a decision read from an allowlisted contract | Source records, case ids, or a transaction sent by the verifier |

## Required threats

| Threat | STRIDE | Boundary | Control now | Still open |
| --- | --- | --- | --- | --- |
| tenant/owner ID tampering | Spoofing, Elevation of privilege | Ingestion | Store reads and deletes filter on the owner id. An empty owner is rejected. Cross-owner reads return not found. | The owner id is not yet taken from a validated session. |
| malicious CSV content | Tampering | Ingestion | There is no CSV parser in this repository. Event fields that are not a case, activity, and interval are rejected by the domain validator. | Formula-leading cells must be escaped when the import parser is added. The import dialog must show the backup notice. |
| oversized or slow imports | Denial of service | Ingestion | Upload size, event count, activity count, chunk size, and dataset quota fail before a quota slot is kept. Import, scenario save, and evidence preparation each return 429 with Retry-After after a fixed per-owner window. | The limiter is in memory for one process. A restart clears it. |
| forged wallet receipts | Spoofing, Repudiation | Contract attestations | The verifier reads chain logs. A browser receipt is not a verification. A missing or rejected decision stays unverified. | The badge that shows "claimed" versus "verified" waits for the UI. |
| fake contract addresses | Spoofing, Tampering | Contract attestations | The address must be on the allowlist and the runtime bytecode hash must match the pinned build. | The allowlist is supplied by the caller. Sepolia deployment is not done. |
| malicious browser extensions | Tampering, Information disclosure | Reviewed scenarios | The response policy sets script-src to 'self', with no inline script and no CDN, and frame-ancestors 'none'. A CSP report stores origins only and drops script samples. | An extension that runs in the browser can still see the page. Wallet confirmation has to happen in the wallet, which is not wired yet. |
| digest replay across deployments | Tampering, Repudiation | Contract attestations | The commitment id is the workspace and scenario. The digest covers the salt and the engine version. Another contract fails the bytecode or allowlist check. | A new deployment needs its own pinned hash. Old bytecode is not upgraded in place. |

## Other STRIDE notes

Information disclosure: digests are what a tenant opts to publish. Source events, case ids, and metrics stay off chain. Referrer-Policy is no-referrer so a scenario URL is not sent with outbound requests. Dataset deletion keeps the digest and the encrypted salt, and deleted data stays in encrypted backups until those backups age out.

Repudiation: dataset create and delete write an audit row with the actor and time. Attestation checks are append-only. Review reversal is not implemented.

Denial of service on the chain path is out of scope for the pilot. The verifier is read-only and does not submit transactions.

Elevation of privilege through a self-reviewed pilot is accepted and must be labeled. The on-chain reviewer is a separate key from the proposer. Multi-role approval is a later phase.
