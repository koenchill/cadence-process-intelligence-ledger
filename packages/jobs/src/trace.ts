const ALLOWED = ["request_id", "job_id", "deploy_id", "tenant_id", "engine_version"] as const;

export type TraceAttributes = Partial<Record<(typeof ALLOWED)[number], string>>;

/** Attributes a collector may export. Event content is not copied from `extra`. */
export function traceAttributes(input: {
  requestId: string;
  deployId: string;
  jobId?: string;
  tenantId?: string;
  engineVersion?: string;
  extra?: Record<string, unknown>;
}): TraceAttributes {
  if (input.requestId.trim() === "" || input.deployId.trim() === "") {
    throw new TypeError("request id and deploy id are required");
  }
  const attributes: TraceAttributes = {
    request_id: input.requestId,
    deploy_id: input.deployId,
  };
  if (input.jobId !== undefined) attributes.job_id = input.jobId;
  if (input.tenantId !== undefined) attributes.tenant_id = input.tenantId;
  if (input.engineVersion !== undefined) attributes.engine_version = input.engineVersion;
  return attributes;
}
