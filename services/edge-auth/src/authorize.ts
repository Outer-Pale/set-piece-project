import { randomUUID } from "node:crypto";
import { problem } from "@outer-pale/chassis-http";
import { errors, jwtVerify } from "jose";
import { mintInternalToken } from "./mint.ts";
import { resolveTenant } from "./tenant.ts";
import type { AuthorizeInput, AuthorizeResult, Deps, Refusal } from "./types.ts";

export const refuse = (status: number, code: string, detail: string, retryable?: boolean): { ok: false } & Refusal => ({
  ok: false,
  status,
  problem: problem(code, status, retryable === undefined ? { detail } : { detail, retryable }),
});

/** Errors that mean the token is bad. A key fetch that failed or timed out is the edge's problem (503). */
export const isBadToken = (e: unknown): boolean =>
  e instanceof errors.JOSEError &&
  !(e instanceof errors.JWKSTimeout) &&
  !(e instanceof errors.JWKSInvalid) &&
  e.code !== "ERR_JOSE_GENERIC";

// The scheme is case-insensitive (RFC 9110 11.1; skeleton review L4).
const BEARER = /^Bearer ([^\s]+)$/i;

/**
 * The token exchange (RESEARCH Pattern 1): verifies a Keycloak access token, resolves the one tenant
 * and mints the internal token. Pure apart from key fetching and the injected clock; the HTTP route
 * is a thin adapter over it. The target service, budget and callers come only from `clients.json`,
 * keyed by `route`.
 */
export async function authorize(input: AuthorizeInput, deps: Deps): Promise<AuthorizeResult> {
  const route = Object.hasOwn(deps.clients.routes, input.route) ? deps.clients.routes[input.route] : undefined;
  if (route === undefined) return refuse(403, "forbidden", "route");
  if (input.route.split(" ")[0] !== input.method) return refuse(400, "bad-request", "method");

  const match = input.authorization === undefined ? null : BEARER.exec(input.authorization);
  if (match === null) return refuse(401, "unauthenticated", "bearer");

  let payload;
  try {
    ({ payload } = await jwtVerify(match[1] as string, deps.keycloakJwks, {
      typ: "at+jwt",
      algorithms: deps.cfg.keycloakAlgs,
      issuer: deps.cfg.keycloakIssuer,
      audience: deps.cfg.edgeClientId,
      requiredClaims: ["sub", "client_id", "jti", "iat", "exp"],
      clockTolerance: "5s",
      currentDate: new Date(deps.clock()),
    }));
  } catch (e) {
    if (isBadToken(e)) return refuse(401, "unauthenticated", (e as errors.JOSEError).code);
    return refuse(503, "unavailable", "token keys cannot be fetched", true);
  }
  const { sub, client_id: clientId, scope } = payload;
  if (typeof sub !== "string" || typeof clientId !== "string") return refuse(401, "unauthenticated", "claims");

  const resolved = resolveTenant(payload["organization"], deps.tenants);
  // A person in no organisation gets a code of their own, so the app can say the account isn't set up.
  if (!resolved.ok) return refuse(403, resolved.reason === "no_organization" ? "no-organization" : "forbidden", resolved.reason);
  if (route.callers === "service") return refuse(403, "forbidden", "callers");

  const internalToken = await mintInternalToken(
    { service: route.service, sub, clientId, tenant: resolved.tenant, scope: typeof scope === "string" ? scope : "" },
    deps.signer,
    deps.cfg,
    deps.clock(),
  );
  return { ok: true, internalToken, correlationId: randomUUID(), budgetMs: route.timeoutMs };
}
