/** Half-open probe. Five failures match the connector retry budget. No remote call is made here. */
export const CIRCUIT = {
  policy: "half-open-probe-v1",
  failureThreshold: 5,
  cooldownMs: 30_000,
  dependencyTimeoutMs: 5_000,
} as const;

export type CircuitStatus = "closed" | "open" | "half_open";

export type CircuitState = {
  status: CircuitStatus;
  consecutiveFailures: number;
  openedAt: number | null;
};

export function closedCircuit(): CircuitState {
  return { status: "closed", consecutiveFailures: 0, openedAt: null };
}

/** One in-flight probe after the cooldown. A second call stays refused until that probe is recorded. */
export function admitCall(state: CircuitState, nowMs: number): { state: CircuitState; admit: boolean } {
  checkState(state);
  checkClock(nowMs);
  if (state.status === "closed") return { state, admit: true };
  if (state.status === "half_open") return { state, admit: false };
  if (state.openedAt === null) throw new TypeError("open circuit has no opened at");
  if (nowMs - state.openedAt < CIRCUIT.cooldownMs) return { state, admit: false };
  return { state: { status: "half_open", consecutiveFailures: state.consecutiveFailures, openedAt: state.openedAt }, admit: true };
}

export function recordOutcome(state: CircuitState, outcome: "ok" | "failed" | "timed_out", nowMs: number): CircuitState {
  checkState(state);
  checkClock(nowMs);
  if (outcome === "ok") return closedCircuit();
  const consecutiveFailures = state.consecutiveFailures + 1;
  if (state.status === "half_open" || consecutiveFailures >= CIRCUIT.failureThreshold) {
    return { status: "open", consecutiveFailures, openedAt: nowMs };
  }
  return { status: "closed", consecutiveFailures, openedAt: null };
}

function checkClock(nowMs: number): void {
  if (!Number.isInteger(nowMs) || nowMs < 0) throw new TypeError("clock must be a non-negative integer");
}

function checkState(state: CircuitState): void {
  if (state.status !== "closed" && state.status !== "open" && state.status !== "half_open") {
    throw new TypeError("unknown circuit status");
  }
  if (!Number.isInteger(state.consecutiveFailures) || state.consecutiveFailures < 0) {
    throw new TypeError("consecutive failures must be a whole number");
  }
}
