import { OutboundSettings } from "@outer-pale/chassis-core";
import { AuthSettings } from "@outer-pale/chassis-http";
import Type from "typebox";

/**
 * The service's settings. `auth` is where tokens are checked: edge-auth's issuer and key set. `outbound` holds the breaker,
 * bulkhead and retries of calls to Keycloak. The Keycloak login is the file /run/secrets/chassis/keycloak_people_secret.
 * Keycloak is not part of readiness and not a start-up dependency: with it down the service runs and answers 503.
 */
export const Config = Type.Object({
  auth: AuthSettings,
  outbound: OutboundSettings,
  /** Keycloak's address on the internal network. */
  keycloakUrl: Type.String({ default: "http://keycloak:8080", minLength: 1 }),
});
