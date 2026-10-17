import assert from "node:assert/strict";
import { test } from "node:test";
import { CSP_REPORT_PATH, securityHeaders } from "../src/headers.ts";
import { readCspReport } from "../src/csp-report.ts";

const APP = "https://pilot.example";
const RPC = "http://127.0.0.1:8545";

test("security headers pin the script source and the RPC origin", () => {
  const headers = securityHeaders({ appOrigin: APP, rpcUrl: RPC });
  const policy = headers["Content-Security-Policy"];
  assert.equal(policy?.includes("script-src 'self'"), true);
  assert.equal(policy?.includes("unsafe-inline"), false);
  assert.equal(policy?.includes("unsafe-eval"), false);
  assert.equal(policy?.includes("frame-ancestors 'none'"), true);
  assert.equal(policy?.includes(`connect-src 'self' ${RPC}`), true);
  assert.equal(policy?.includes(`report-uri ${CSP_REPORT_PATH}`), true);
  assert.equal(policy?.includes("cdn"), false);
  assert.equal(headers["Strict-Transport-Security"], "max-age=31536000; includeSubDomains");
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["Referrer-Policy"], "no-referrer");
  assert.equal(headers["Permissions-Policy"]?.includes("camera=()"), true);
});

test("origins with a path, credentials, or a public http host are rejected", () => {
  assert.throws(() => securityHeaders({ appOrigin: "https://pilot.example/app", rpcUrl: RPC }));
  assert.throws(() => securityHeaders({ appOrigin: "https://user:pass@pilot.example", rpcUrl: RPC }));
  assert.throws(() => securityHeaders({ appOrigin: APP, rpcUrl: "http://rpc.example" }));
  assert.throws(() => securityHeaders({ appOrigin: "http://127.0.0.1:3000", rpcUrl: RPC }));
});

test("a CSP report keeps origins and drops the script sample", () => {
  const secret = "case-secret-should-not-survive";
  const accepted = readCspReport({
    "csp-report": {
      "document-uri": "https://pilot.example/workspace/case-1",
      "violated-directive": "script-src 'self'",
      "blocked-uri": "https://cdn.example/inject.js",
      "source-file": "https://pilot.example/app.js",
      "script-sample": secret,
      disposition: "enforce",
      "line-number": 4,
    },
  });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.report.documentOrigin, "https://pilot.example");
  assert.equal(accepted.report.blockedOrigin, "https://cdn.example");
  assert.equal(accepted.report.violatedDirective, "script-src 'self'");
  assert.equal(JSON.stringify(accepted).includes(secret), false);
  assert.equal(readCspReport({ "csp-report": [] }).ok, false);
  assert.equal(readCspReport(null).ok, false);
});
