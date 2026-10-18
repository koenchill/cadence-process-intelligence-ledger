import { allows, type Role } from "./roles.ts";

export type ReviewDenial = "self_review" | "missing_role";

export type ReviewDecision = { allowed: true } | { allowed: false; status: 403; reason: ReviewDenial };

/** The reviewer cannot be the person who prepared the scenario, even when they also hold the reviewer role. */
export function decideReview(input: { roles: readonly Role[]; preparer: string; reviewer: string }): ReviewDecision {
  if (input.preparer.trim() === "" || input.reviewer.trim() === "") throw new TypeError("preparer and reviewer are required");
  if (input.reviewer === input.preparer) return { allowed: false, status: 403, reason: "self_review" };
  if (!allows(input.roles, "review_scenario")) return { allowed: false, status: 403, reason: "missing_role" };
  return { allowed: true };
}
