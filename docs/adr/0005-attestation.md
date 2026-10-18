# ADR 0005: Attestation network

## Status

Accepted for Phase 7.

## Decision

The production network is OP Mainnet.

Mainnet is not the attestation network. A digest registration is a small call, and mainnet’s fee is the wrong default. OP Mainnet settles to Ethereum, so the data availability is Ethereum’s. Finality for a value transfer still waits out the challenge window; this registry only treats a digest as verified after the caller’s confirmation depth.

Custody is customer-held. This repository does not create a vendor multisig or a deployer key.

No contract is deployed. Sepolia remains the named test network, and it is not connected either. Chain id 31337 stays the local test chain.

## Verification

A tenant must opt in before a digest is checked. Without that opt-in the verifier does not read the chain.

A replayed receipt and a revoked signer stay unverified. So do a wrong chain, an unlisted contract, a bytecode mismatch, a bad digest, and a rejected decision.

The contract audit of `ProcessEvidence` records one registration event, one decision event, immutable proposer and reviewer roles, no upgrade path, a proposer distinct from the reviewer, and a commitment id derived from the workspace and the scenario. A decision cannot be reversed.

The pinned runtime bytecode hash is computed from LF source. A Windows checkout does not change that hash.

Sepolia deploy preconditions check the chain id and the pinned runtime hash. No deployer key is an argument. Deploy, register, decide, and verify are not run by this check. This check does not send a transaction.
