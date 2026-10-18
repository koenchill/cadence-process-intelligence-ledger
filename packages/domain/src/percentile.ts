/** Type-7 percentile (PERCENTILE.INC). `sortedAscending` must already be sorted. */
export function percentile(sortedAscending: readonly number[], p: number): number | null {
  if (sortedAscending.length === 0) return null;
  if (p < 0 || p > 1) throw new RangeError("percentile must be between 0 and 1");
  if (sortedAscending.length === 1) return sortedAscending[0] ?? null;
  const rank = (sortedAscending.length - 1) * p;
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const low = sortedAscending[lower];
  const high = sortedAscending[upper];
  if (low === undefined || high === undefined) return null;
  if (lower === upper) return low;
  return low * (1 - (rank - lower)) + high * (rank - lower);
}

export function median(sortedAscending: readonly number[]): number | null {
  return percentile(sortedAscending, 0.5);
}
