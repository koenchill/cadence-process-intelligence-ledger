/** Pilot ceilings from the revised plan. Raise them only after a measured benchmark. */
export const LIMITS = {
  maxUploadBytes: 2 * 1024 * 1024,
  maxEvents: 5_000,
  maxActivities: 35,
  maxDatasetsPerOwner: 30,
  /** Kept far under D1's row ceiling. */
  maxChunkBytes: 256 * 1024,
} as const;

export type StoreLimits = {
  maxUploadBytes: number;
  maxEvents: number;
  maxActivities: number;
  maxDatasetsPerOwner: number;
  maxChunkBytes: number;
};
