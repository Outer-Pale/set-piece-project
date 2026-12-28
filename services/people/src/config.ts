import { AuthzSettings } from "@outer-pale/chassis-authz";
import { OutboundSettings } from "@outer-pale/chassis-core";
import { DbSettings } from "@outer-pale/chassis-db";
import { AuthSettings } from "@outer-pale/chassis-http";
import Type from "typebox";

const Use = (url: string) => Type.Object({ url: Type.String({ default: url, minLength: 1 }) }, { default: {} });

/**
 * The service's settings. `auth` is where tokens are checked: edge-auth's issuer and key set. `db` is where its database is.
 * `authz` is where OpenFGA is and which store and model to ask. `outbound` holds the breaker, bulkhead and retries of each
 * target. `uses` names the services this one calls: permissions (grants) and edge-auth (service tokens). The Keycloak login is
 * the file /run/secrets/chassis/keycloak_people_secret.
 * Keycloak is not part of readiness and not a start-up dependency: with it down the service runs and answers 503.
 */
export const Config = Type.Object({
  auth: AuthSettings,
  db: DbSettings,
  authz: AuthzSettings,
  outbound: OutboundSettings,
  /** Keycloak's address on the internal network. */
  keycloakUrl: Type.String({ default: "http://keycloak:8080", minLength: 1 }),
  /** The username of the person made each organisation's first admin (src/first-admin.ts). Empty makes nobody one. */
  firstAdmin: Type.String({ default: "" }),
  uses: Type.Object({ permissions: Use("http://permissions:8080"), "edge-auth": Use("http://edge-auth:8080") }, { default: {} }),
});
