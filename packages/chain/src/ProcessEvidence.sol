// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Independent attestation of an evidence digest.
/// Roles are assigned once in the constructor and have no setter.
/// There is no upgrade path and a decision cannot be reversed.
contract ProcessEvidence {
    address public proposer;
    address public reviewer;

    struct Record {
        bytes32 digest;
        bool registered;
        bool decided;
        bool approved;
    }

    mapping(bytes32 => Record) private records;

    event EvidenceRegistered(bytes32 indexed id, bytes32 digest, address proposer);
    event EvidenceDecided(bytes32 indexed id, bool approved, address reviewer);

    error ZeroAddress();
    error SameRole();
    error NotProposer();
    error NotReviewer();
    error AlreadyRegistered();
    error NotRegistered();
    error AlreadyDecided();

    constructor(address proposer_, address reviewer_) {
        if (proposer_ == address(0) || reviewer_ == address(0)) revert ZeroAddress();
        if (proposer_ == reviewer_) revert SameRole();
        proposer = proposer_;
        reviewer = reviewer_;
    }

    /// @dev keccak256(abi.encode(workspaceId, scenarioId)). The same pair cannot be registered twice.
    function commitmentId(bytes32 workspaceId, bytes32 scenarioId) external pure returns (bytes32) {
        return keccak256(abi.encode(workspaceId, scenarioId));
    }

    function register(bytes32 id, bytes32 digest) external {
        if (msg.sender != proposer) revert NotProposer();
        Record storage record = records[id];
        if (record.registered) revert AlreadyRegistered();
        record.digest = digest;
        record.registered = true;
        emit EvidenceRegistered(id, digest, msg.sender);
    }

    function decide(bytes32 id, bool approved) external {
        if (msg.sender != reviewer) revert NotReviewer();
        Record storage record = records[id];
        if (!record.registered) revert NotRegistered();
        if (record.decided) revert AlreadyDecided();
        record.decided = true;
        record.approved = approved;
        emit EvidenceDecided(id, approved, msg.sender);
    }

    function get(bytes32 id) external view returns (bytes32 digest, bool registered, bool decided, bool approved) {
        Record storage record = records[id];
        return (record.digest, record.registered, record.decided, record.approved);
    }
}
