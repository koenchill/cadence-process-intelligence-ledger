export type SurvivalObservation = {
  timeMs: number;
  /** True when the case completed. False when observation stopped first. */
  event: boolean;
};

export type SurvivalPoint = {
  timeMs: number;
  survival: number;
};

/** Product-limit estimator. Median is the earliest time where survival drops to 0.5 or below. */
export function kaplanMeier(observations: readonly SurvivalObservation[]): {
  points: SurvivalPoint[];
  medianMs: number | null;
} {
  const sorted = [...observations].sort((left, right) => left.timeMs - right.timeMs);
  let atRisk = sorted.length;
  let survival = 1;
  const points: SurvivalPoint[] = [];
  let index = 0;
  while (index < sorted.length) {
    const timeMs = sorted[index]?.timeMs;
    if (timeMs === undefined) break;
    let events = 0;
    let censored = 0;
    while (index < sorted.length && sorted[index]?.timeMs === timeMs) {
      if (sorted[index]?.event) events += 1;
      else censored += 1;
      index += 1;
    }
    if (events > 0 && atRisk > 0) {
      survival *= 1 - events / atRisk;
      points.push({ timeMs, survival });
    }
    atRisk -= events + censored;
  }
  return {
    points,
    medianMs: points.find((point) => point.survival <= 0.5)?.timeMs ?? null,
  };
}
