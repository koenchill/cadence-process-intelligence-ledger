import { createServer, type Server } from "node:http";
import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import type { TokenClaims } from "../src/token.ts";

const AUDIENCE = "cadence-pilot";
const KID = "customer-idp-1";

export type LocalIdentityProvider = {
  issuer: string;
  audience: string;
  sign(claims: TokenClaims): string;
  close(): Promise<void>;
};

/** Ephemeral provider for tests. The private key is generated here and is not a product secret. */
export async function startLocalIdentityProvider(): Promise<LocalIdentityProvider> {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const published = { ...jwk, kid: KID, alg: "ES256", use: "sig" };
  const server = createServer((request, response) => {
    const path = request.url?.split("?")[0];
    if (path === "/.well-known/openid-configuration") {
      const issuer = issuerOf(server);
      send(response, {
        issuer,
        jwks_uri: `${issuer}/jwks`,
        id_token_signing_alg_values_supported: ["ES256"],
      });
      return;
    }
    if (path === "/jwks") {
      send(response, { keys: [published] });
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const issuer = issuerOf(server);
  return {
    issuer,
    audience: AUDIENCE,
    sign(claims) {
      return signEs256(claims, privateKey);
    },
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

function signEs256(claims: TokenClaims, privateKey: KeyObject): string {
  const header = base64url(Buffer.from(JSON.stringify({ alg: "ES256", typ: "JWT", kid: KID })));
  const payload = base64url(
    Buffer.from(
      JSON.stringify({
        iss: claims.issuer,
        aud: claims.audience,
        exp: claims.expiresAtSec,
        sub: claims.subject,
        tenant_id: claims.tenantId,
        nonce: claims.nonce,
      }),
    ),
  );
  const signature = createSign("SHA256").update(`${header}.${payload}`).sign({ key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${header}.${payload}.${base64url(signature)}`;
}

function issuerOf(server: Server): string {
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("identity provider did not bind");
  return `http://127.0.0.1:${address.port}`;
}

function send(response: import("node:http").ServerResponse, body: unknown): void {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function base64url(bytes: Buffer): string {
  return bytes.toString("base64url");
}
