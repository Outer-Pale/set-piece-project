import { createLocalJWKSet, createRemoteJWKSet, type JWTVerifyGetKey } from "jose";
import { isBadToken } from "./authorize.ts";

/**
 * Keycloak's key set for token verification, kept usable while Keycloak is down (RES-03; skeleton review M22).
 * jose refetches the set once it is older than `cacheMaxAge` (10 minutes by default) and has no stale fallback, so with
 * Keycloak down a valid token was refused once the cache aged. When a fetch fails (network error, timeout, a non-200
 * or a body that is not a key set), the last set fetched answers instead. A bad token is still refused as before, and
 * with nothing fetched yet the failure stands. An `edge-auth` restart during an outage still starts with no keys.
 */
export function keycloakKeySet(url: URL, options: { timeoutDuration: number; cacheMaxAge?: number }): JWTVerifyGetKey {
  const remote = createRemoteJWKSet(url, options);
  return async (header, token) => {
    try {
      return await remote(header, token);
    } catch (e) {
      const last = remote.jwks();
      if (isBadToken(e) || last === undefined) throw e;
      return createLocalJWKSet(last)(header, token);
    }
  };
}
