# ADR 0016: Case key rotation

## Status

Accepted as the pseudonymization rotation. No key management service is connected.

## Decision

A case key is rotated into a new dataset version. The caller supplies the previous key and the next key. The next hashes use only the next key. The previous version is not rewritten.

A retired key cannot hash a new case. The raw case key is not stored on the rotation result. The keys are not written by this check.
