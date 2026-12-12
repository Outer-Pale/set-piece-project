import { createLocalJWKSet, createRemoteJWKSet, errors, type JSONWebKeySet, type JWTVerifyGetKey } from "jose";
import { isBadToken } from "./authorize.ts";

/**
 * Keycloak's key set for token verification, kept usable while Keycloak is down (RES-03; skeleton review M22).
 * jose refetches the set once it is older than `cacheMaxAge` (10 minutes by default) and has no stale fallback, so with
 * Keycloak down a valid token was refused once the cache aged. When a fetch fails (network error, timeout, a non-200
 * or a body that is not a key set), the last set fetched answers instead. A bad token is still refused as before; a
 * token whose key the last set lacks, or any token with nothing fetched yet, keeps the fetch failure (503). The last
 * set is trusted for as long as fetches fail: Keycloak's tokens live minutes, and a key it drops is dropped here at the
 * first fetch that succeeds. An `edge-auth` restart during an outage still starts with no keys.
 */
export function keycloakKeySet(url: URL, options: { timeoutDuration: number; cacheMaxAge?: number }): JWTVerifyGetKey {
  const remote = createRemoteJWKSet(url, options);
  let stale: { set: JSONWebKeySet; keys: JWTVerifyGetKey } | undefined;
  return async (header, token) => {
    try {
      return await remote(header, token);
    } catch (e) {
      const last = remote.jwks();
      if (isBadToken(e) || last === undefined) throw e;
      if (stale?.set !== last) stale = { set: last, keys: createLocalJWKSet(last) };
      try {
        return await stale.keys(header, token);
      } catch (inner) {
        // A key the last set lacks may be one Keycloak rotated in before it went down: keys cannot be fetched (503).
        if (inner instanceof errors.JWKSNoMatchingKey) throw e;
        throw inner;
      }
    }
  };
}
