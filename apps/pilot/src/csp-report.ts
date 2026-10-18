export type CspReport = {
  violatedDirective: string;
  disposition: string;
  blockedOrigin: string;
  documentOrigin: string;
};

export type CspReportResult = { ok: true; report: CspReport } | { ok: false; reason: "malformed" };

const MAX_FIELD = 200;

/** Accept a legacy report-uri body. Page text and script samples are dropped. */
export function readCspReport(body: unknown): CspReportResult {
  if (!isPlainObject(body)) return { ok: false, reason: "malformed" };
  const report = body["csp-report"];
  if (!isPlainObject(report)) return { ok: false, reason: "malformed" };
  const violatedDirective = boundedString(report["violated-directive"]);
  const disposition = boundedString(report["disposition"]);
  const blocked = boundedString(report["blocked-uri"]);
  const document = boundedString(report["document-uri"]);
  if (!violatedDirective || !disposition || !blocked || !document) return { ok: false, reason: "malformed" };
  return {
    ok: true,
    report: {
      violatedDirective,
      disposition,
      blockedOrigin: originOrToken(blocked),
      documentOrigin: originOrToken(document),
    },
  };
}

function originOrToken(value: string): string {
  if (value === "inline" || value === "eval" || value === "self" || value === "data") return value;
  try {
    return new URL(value).origin;
  } catch {
    return "invalid";
  }
}

function boundedString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_FIELD) return null;
  return trimmed;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
