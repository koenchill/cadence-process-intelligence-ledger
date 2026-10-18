/** Regions a tenant may select. There is no default. */
export const REGIONS = ["eu", "us"] as const;
export type Region = (typeof REGIONS)[number];

/**
 * Commercial host for Phase 3. One platform.
 * AWS is not added beside it. No account is connected in this repository.
 */
export const HOSTING = {
  platform: "cloudflare",
  api: "workers",
  queue: "cloudflare-queues",
  files: "r2",
  database: "postgresql-hyperdrive",
  regions: REGIONS,
} as const;

/** Worker contract tested here. The host queue replaces this table once an account exists. */
export const LEASE_PROTOCOL = "sqlite-lease-v1";

/** One unexpired lease per tenant, then the oldest queued job. */
export const FAIRNESS = "one-in-flight-per-tenant-v1";

export const LEASE_MS = 30_000;

export function requireRegion(value: string): Region {
  if (value === "eu" || value === "us") return value;
  throw new TypeError("region must be eu or us");
}
