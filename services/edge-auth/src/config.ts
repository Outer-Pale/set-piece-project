import { AuthSettings } from "@outer-pale/chassis-http";
import Type from "typebox";
import type { AuthorizeConfig } from "./types.ts";

/** The `iss` of every internal token (D-06). */
export const DEFAULT_EDGE_ISSUER = "http://edge-auth:8080";

/**
 * The service's settings. `auth` is where tokens are checked (edge-auth has no token-bearing route, so
 * it is only there for the chassis). The environment names follow the loader's rule:
 * `edgeAuthIssuer` is `EDGE_AUTH_ISSUER`, which the generated Compose entry sets (plan 02-08).
 * The signing key is not a setting: it is read only from `/run/secrets/chassis/edge_auth_signing_key` (D-10).
 */
export const Config = Type.Object({
  auth: AuthSettings,
  /** The exact `iss` of Keycloak's access tokens: the realm's public URL, the same as Keycloak's `KC_HOSTNAME` (02-05). */
  keycloakIssuer: Type.String({ default: "http://localhost:8080/realms/setpiece", minLength: 1 }),
  /** Where Keycloak's signing keys are fetched, on the internal network. */
  keycloakJwksUrl: Type.String({
    default: "http://keycloak:8080/realms/setpiece/protocol/openid-connect/certs",
    minLength: 1,
  }),
  keycloakAlgs: Type.Array(Type.String({ minLength: 1 }), { default: ["RS256"], minItems: 1 }),
  edgeClientId: Type.String({ default: "setpiece-edge", minLength: 1 }),
  /** The `iss` of the internal tokens this service mints. */
  edgeAuthIssuer: Type.String({ default: DEFAULT_EDGE_ISSUER, minLength: 1 }),
  tenantsFile: Type.String({ default: "/etc/edge-auth/tenants.yaml", minLength: 1 }),
  clientsFile: Type.String({ default: "/etc/edge-auth/clients.json", minLength: 1 }),
  /** One file per calling service, `<service>`, holding its client secret (D-28). Mounted by the generated Compose entry (05-22). */
  clientSecretsDir: Type.String({ default: "/run/secrets/chassis/clients", minLength: 1 }),
});

/** The settings of `authorize`, with the defaults of REQ-5.7 (RS256, client `setpiece-edge`, A4 and A16). */
export function authorizeConfig(overrides: Partial<AuthorizeConfig> & Pick<AuthorizeConfig, "keycloakIssuer">): AuthorizeConfig {
  return {
    edgeClientId: "setpiece-edge",
    keycloakAlgs: ["RS256"],
    edgeIssuer: DEFAULT_EDGE_ISSUER,
    ...overrides,
  };
}
