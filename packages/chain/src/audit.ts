/** Findings from the ProcessEvidence source. An empty list is a passing audit of this file. */
export function contractAuditFindings(source: string): string[] {
  const findings: string[] = [];
  if (!source.includes("event EvidenceRegistered(bytes32 indexed id, bytes32 digest, address proposer)")) {
    findings.push("missing_registration_event");
  }
  if (!source.includes("event EvidenceDecided(bytes32 indexed id, bool approved, address reviewer)")) {
    findings.push("missing_decision_event");
  }
  if (!source.includes("if (proposer_ == reviewer_) revert SameRole()")) findings.push("proposer_may_review");
  if (!source.includes("revert ZeroAddress()")) findings.push("zero_address");
  if (!source.includes("error AlreadyDecided()")) findings.push("decision_can_reverse");
  if (!source.includes("return keccak256(abi.encode(workspaceId, scenarioId))")) findings.push("unstable_commitment_id");
  if (/delegatecall|selfdestruct|upgradeTo|UUPS|TransparentUpgradeableProxy/i.test(source)) findings.push("upgrade_path");
  if ((source.match(/proposer\s*=/g) ?? []).length !== 1) findings.push("mutable_proposer");
  if ((source.match(/reviewer\s*=/g) ?? []).length !== 1) findings.push("mutable_reviewer");
  return findings;
}
