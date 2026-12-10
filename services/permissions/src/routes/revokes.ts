import { bodySchema, writeRoute } from "./grants.ts";

/**
 * `POST /v1/revokes`: a revoke from the service that owns the object's type, sent before that service's change (D-14),
 * with a service-context token (never through Kong). The body is chassis-authz's `bodies/revokes.v1.json`; its version is
 * the sender's row version plus one, so a retried revoke is identical and stores nothing the second time.
 */
export const revoke = writeRoute("revoke", "/v1/revokes", bodySchema("revokes.v1.json"));
