/** A database transaction stays off the network. This check does not open a connection. */
export const SERIALIZATION_ATTEMPTS = 3;

export type WorkKind = "database" | "http" | "wallet";

export function admitWork(input: {
  transactionOpen: boolean;
  externalCallOpen: boolean;
  next: WorkKind;
}): { ok: true } | { ok: false; reason: "transaction_open" } {
  if (input.transactionOpen && (input.next === "http" || input.next === "wallet")) {
    return { ok: false, reason: "transaction_open" };
  }
  if (input.externalCallOpen && input.next === "database") return { ok: false, reason: "transaction_open" };
  return { ok: true };
}

/** Attempt 1 is the first try. Past the budget, the caller stops. */
export function serializationAttempt(attempt: number): void {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > SERIALIZATION_ATTEMPTS) {
    throw new TypeError("serialization attempt is outside the budget");
  }
}
