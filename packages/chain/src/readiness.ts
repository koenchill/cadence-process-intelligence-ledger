import type { Hex } from "viem";
import { CONNECTED_NETWORK } from "./network.ts";

export const SEPOLIA_DEPLOY_STEPS = ["deploy", "register", "decide", "verify"] as const;

export type SepoliaDeployStep = (typeof SEPOLIA_DEPLOY_STEPS)[number];

/** Preconditions for a later Sepolia deploy. This function does not send a transaction. */
export function sepoliaDeployPreconditions(input: {
  chainId: number;
  runtimeCodeHash: Hex;
  expectedRuntimeCodeHash: Hex;
}): { ready: boolean; deployed: false; steps: Record<SepoliaDeployStep, "not_run"> } {
  const steps = {
    deploy: "not_run",
    register: "not_run",
    decide: "not_run",
    verify: "not_run",
  } as const;
  const ready =
    CONNECTED_NETWORK.deployed === false &&
    input.chainId === CONNECTED_NETWORK.chainId &&
    input.runtimeCodeHash === input.expectedRuntimeCodeHash;
  return { ready, deployed: false, steps };
}
