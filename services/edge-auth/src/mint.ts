import { randomUUID } from "node:crypto";
import { InternalTokenClaims } from "@outer-pale/chassis-http";
import { SignJWT } from "jose";
import Value from "typebox/value";
import type { AuthorizeConfig, Signer } from "./types.ts";

/** Seconds an internal token lives (IDN-01, ADR 0012). */
export const INTERNAL_TOKEN_LIFETIME_S = 60;

export interface MintInput {
  /** The service the token is addressed to: the route's service in `clients.json`. */
  service: string;
  sub: string;
  clientId: string;
  tenant: string;
  scope: string;
}

/**
 * Signs the internal token: EdDSA, `typ` `at+jwt`, `kid` the key's thumbprint, `exp` = `iat` + 60,
 * no `act`. The claims are checked against the chassis's `InternalTokenClaims` before signing, so
 * the edge cannot mint what a service would refuse.
 */
export async function mintInternalToken(
  input: MintInput,
  signer: Signer,
  cfg: Pick<AuthorizeConfig, "edgeIssuer">,
  nowMs: number,
): Promise<string> {
  const iat = Math.floor(nowMs / 1000);
  const claims: InternalTokenClaims = {
    iss: cfg.edgeIssuer,
    aud: input.service,
    sub: input.sub,
    client_id: input.clientId,
    tenant: input.tenant,
    scope: input.scope,
    jti: randomUUID(),
    iat,
    exp: iat + INTERNAL_TOKEN_LIFETIME_S,
  };
  if (!Value.Check(InternalTokenClaims, claims)) throw new Error("internal token claims do not match InternalTokenClaims");
  return new SignJWT({ ...claims }).setProtectedHeader({ alg: "EdDSA", typ: "at+jwt", kid: signer.kid }).sign(signer.privateKey);
}
