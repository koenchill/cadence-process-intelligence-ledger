/** Response policy for the pilot app. The UI shell calls this; it does not choose hosts of its own. */

export const CSP_REPORT_PATH = "/csp-report";

const HSTS_MAX_AGE_SECONDS = 31_536_000;

export function securityHeaders(input: { appOrigin: string; rpcUrl: string }): Readonly<Record<string, string>> {
  const appOrigin = httpsOrigin(input.appOrigin);
  const rpcOrigin = rpcOriginOf(input.rpcUrl);
  const connectSrc = rpcOrigin === appOrigin ? "'self'" : `'self' ${rpcOrigin}`;
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    "connect-src " + connectSrc,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    `report-uri ${CSP_REPORT_PATH}`,
  ].join("; ");

  return {
    "Content-Security-Policy": policy,
    "Strict-Transport-Security": `max-age=${HSTS_MAX_AGE_SECONDS}; includeSubDomains`,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  };
}

function httpsOrigin(value: string): string {
  const url = parseOrigin(value);
  if (url.protocol !== "https:") throw new TypeError("app origin must be https");
  return url.origin;
}

function rpcOriginOf(value: string): string {
  const url = parseOrigin(value);
  const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol === "https:" || (url.protocol === "http:" && loopback)) return url.origin;
  throw new TypeError("rpc origin must be https, or http on loopback");
}

function parseOrigin(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError("origin must be an absolute URL");
  }
  if (url.username !== "" || url.password !== "") throw new TypeError("origin cannot include credentials");
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
    throw new TypeError("origin cannot include a path, query, or hash");
  }
  return url;
}
