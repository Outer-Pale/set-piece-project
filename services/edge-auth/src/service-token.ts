import { createHash, timingSafeEqual } from "node:crypto";
import { decodeJwt } from "jose";
import { refuse } from "./authorize.ts";
import { INTERNAL_TOKEN_LIFETIME_S, mintInternalToken } from "./mint.ts";
import { NIL_TENANT } from "./tenant.ts";
import type { ServiceTokenDeps, ServiceTokenInput, ServiceTokenResult, Throttle } from "./types.ts";

/** Failures from one source within the window before it is slowed (D-28, Pitfall 12). */
export const THROTTLE_FAILURES = 5;
export const THROTTLE_WINDOW_MS = 60_000;

/** An in-memory failure counter per source address. */
export function createThrottle(): Throttle {
  const failures = new Map<string, number[]>();
  const recent = (remote: string, nowMs: number): number[] => {
    const kept = (failures.get(remote) ?? []).filter((t) => nowMs - t < THROTTLE_WINDOW_MS);
    if (kept.length > 0) failures.set(remote, kept);
    else failures.delete(remote);
    return kept;
  };
  return {
    retryAfter(remote, nowMs) {
      const kept = recent(remote, nowMs);
      if (kept.length < THROTTLE_FAILURES) return 0;
      return Math.max(1, Math.ceil(((kept[0] as number) + THROTTLE_WINDOW_MS - nowMs) / 1000));
    },
    fail(remote, nowMs) {
      failures.set(remote, [...recent(remote, nowMs), nowMs]);
    },
  };
}

const BASIC = /^Basic ([A-Za-z0-9+/]+={0,2})$/;
const digest = (s: string): Buffer => createHash("sha256").update(s).digest();
const DUMMY = digest("no such service");

/** `{ name, secret }` from a Basic header, or null when it is absent or malformed. */
function parseBasic(header: string | undefined): { name: string; secret: string } | null {
  const m = header === undefined ? null : BASIC.exec(header);
  if (m === null) return null;
  const text = Buffer.from(m[1] as string, "base64").toString("utf8");
  const i = text.indexOf(":");
  return i < 1 ? null : { name: text.slice(0, i), secret: text.slice(i + 1) };
}

/**
 * The service-context token exchange (CONTEXT D-28, R-5): a service proves itself with its own client
 * secret and gets a 60 s token addressed to one audience it declared in `calls`, for one listed tenant.
 * The token carries the service's identity only, never a person's (AUTHZ-04).
 * A wrong secret, an unknown service and a missing header give the same refusal.
 */
export async function serviceToken(input: ServiceTokenInput, deps: ServiceTokenDeps): Promise<ServiceTokenResult> {
  const now = deps.clock();
  const wait = deps.throttle.retryAfter(input.remote, now);
  if (wait > 0) return { ...refuse(429, "too-many-requests", "too many failed attempts", true), retryAfterS: wait };

  const unauthenticated = (): ServiceTokenResult => {
    deps.throttle.fail(input.remote, now);
    return refuse(401, "unauthenticated", "credentials");
  };
  const basic = parseBasic(input.authorization);
  const known = basic !== null && deps.clientSecrets.has(basic.name);
  // Always compare, so an unknown service costs the same as a wrong secret.
  const expected = known ? digest(deps.clientSecrets.get((basic as { name: string }).name) as string) : DUMMY;
  const given = basic === null ? DUMMY : digest(basic.secret);
  const equal = timingSafeEqual(expected, given);
  if (basic === null || !known || !equal) return unauthenticated();

  const audiences = deps.clients.calls !== undefined && Object.hasOwn(deps.clients.calls, basic.name) ? deps.clients.calls[basic.name] : undefined;
  if (audiences === undefined || !audiences.includes(input.audience)) return refuse(403, "forbidden", "audience");
  if (input.tenant === NIL_TENANT) return refuse(403, "forbidden", "reserved_tenant");
  if (!deps.tenants.some((t) => t.id === input.tenant)) return refuse(403, "forbidden", "unknown_tenant");

  const sub = `svc:${basic.name}`;
  const token = await mintInternalToken(
    { service: input.audience, sub, clientId: sub, tenant: input.tenant, scope: "" },
    deps.signer,
    deps.cfg,
    now,
  );
  return { ok: true, token, expiresIn: INTERNAL_TOKEN_LIFETIME_S, claims: { jti: decodeJwt(token).jti as string, sub } };
}
