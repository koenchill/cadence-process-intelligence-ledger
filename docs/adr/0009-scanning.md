# ADR 0009: Dependency and secret scanning

## Status

Accepted as the CI scan row. It does not certify the dependency tree.

## Decision

Production high and critical findings fail the job. A finding counts as production when its lockfile path is not marked as a development dependency and no ancestor path is. Development findings do not fail the job. Ganache findings were not patched. The offered fix is a major downgrade, and that change was not made.

No container image is scanned. Containers are not used. The security contact is unset. No patch clock is running. Moderate and low findings do not fail the job.

The secret scan rejects a private-key block, an AWS access key id, and an npm token. A hex digest is not a secret. A public Hardhat test key is not a secret. The CycloneDX SBOM is generated in CI and is not committed.

The root package version is 0.0.0. A missing version is a range, and the SBOM rejects a range.
