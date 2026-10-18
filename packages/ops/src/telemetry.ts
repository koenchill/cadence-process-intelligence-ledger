/** Names from the launch plan. A collector is not connected. */
export const TELEMETRY_SINK = { collector: "not_connected" } as const;

export const METRIC_NAMES = [
  "import_rejection",
  "event_count",
  "analysis_duration_ms",
  "query_latency_ms",
  "review_conflict",
  "commitment_created",
  "wallet_error",
  "verifier_outcome",
  "candidate_confirmation_rate",
  "realization_error",
] as const;

export type MetricName = (typeof METRIC_NAMES)[number];

const LABEL_KEYS = ["tenant_id", "engine_version", "reason", "outcome"] as const;

type LabelKey = (typeof LABEL_KEYS)[number];

const LABEL_PATTERN: Record<LabelKey, RegExp> = {
  tenant_id: /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/,
  engine_version: /^\d+\.\d+\.\d+$/,
  reason: /^[a-z][a-z0-9_]{0,63}$/,
  outcome: /^[a-z][a-z0-9_]{0,63}$/,
};

export type MetricPoint = {
  name: MetricName;
  value: number;
  labels: Partial<Record<LabelKey, string>>;
};

/** A count or duration. Keys outside the label allowlist are dropped, including event content. */
export function recordMetric(input: {
  name: string;
  value: number;
  labels?: Record<string, string>;
}): MetricPoint {
  if (!isMetricName(input.name)) throw new TypeError("unknown metric");
  if (!Number.isFinite(input.value) || input.value < 0) throw new TypeError("metric value must be a non-negative finite number");
  const labels: Partial<Record<LabelKey, string>> = {};
  for (const key of LABEL_KEYS) {
    const value = input.labels?.[key];
    if (value === undefined) continue;
    if (!LABEL_PATTERN[key].test(value)) throw new TypeError(`${key} is not a metric label`);
    labels[key] = value;
  }
  return { name: input.name, value: input.value, labels };
}

function isMetricName(name: string): name is MetricName {
  return (METRIC_NAMES as readonly string[]).includes(name);
}
