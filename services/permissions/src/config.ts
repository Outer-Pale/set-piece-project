import { AuthzSettings } from "@outer-pale/chassis-authz";
import { OutboundSettings } from "@outer-pale/chassis-core";
import { DbSettings } from "@outer-pale/chassis-db";
import { AuthSettings } from "@outer-pale/chassis-http";
import Type from "typebox";

/**
 * The service's settings. `auth` is where tokens are checked: edge-auth's issuer and key set. `db` is where its database is.
 * `authz` is where OpenFGA is and which store and model to write to (the ids come from fga-init, through generated/fga.env);
 * permissions is the only service that writes relationships (AUTHZ-04). `outbound` holds the breaker, bulkhead and retries
 * of each target. The OpenFGA key is the file /run/secrets/chassis/openfga-key, which the generated Compose file mounts.
 * OpenFGA is not in `uses`: a `uses` entry becomes a start-up dependency, and OpenFGA must never be one (R-6).
 */
export const Config = Type.Object({
  auth: AuthSettings,
  db: DbSettings,
  authz: AuthzSettings,
  outbound: OutboundSettings,
});
