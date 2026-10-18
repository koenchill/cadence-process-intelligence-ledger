import { traceAttributes } from "./trace.ts";

const MESSAGE = /^[a-z][a-z0-9_]{0,63}$/;

export type ReproductionFixture = {
  request_id: string;
  job_id: string | null;
  deploy_id: string;
  tenant_id: string;
  engine_version: string;
  event_count: number;
  rejection_count: number;
  message: string;
};

/** Ids shared with a trace. Counts only. Event content passed beside the ids is not copied. */
export function reproductionFixture(input: {
  requestId: string;
  deployId: string;
  tenantId: string;
  engineVersion: string;
  eventCount: number;
  rejectionCount: number;
  message: string;
  jobId?: string;
  events?: unknown;
  caseId?: string;
}): ReproductionFixture {
  if (input.tenantId.trim() === "" || input.engineVersion.trim() === "") {
    throw new TypeError("tenant id and engine version are required");
  }
  if (!Number.isInteger(input.eventCount) || input.eventCount < 0) throw new TypeError("event count must be a whole number");
  if (!Number.isInteger(input.rejectionCount) || input.rejectionCount < 0) {
    throw new TypeError("rejection count must be a whole number");
  }
  if (!MESSAGE.test(input.message)) throw new TypeError("message must be a diagnostic code");
  const trace = traceAttributes({
    requestId: input.requestId,
    deployId: input.deployId,
    tenantId: input.tenantId,
    engineVersion: input.engineVersion,
    jobId: input.jobId,
  });
  return {
    request_id: trace.request_id ?? "",
    job_id: trace.job_id ?? null,
    deploy_id: trace.deploy_id ?? "",
    tenant_id: trace.tenant_id ?? "",
    engine_version: trace.engine_version ?? "",
    event_count: input.eventCount,
    rejection_count: input.rejectionCount,
    message: input.message,
  };
}
