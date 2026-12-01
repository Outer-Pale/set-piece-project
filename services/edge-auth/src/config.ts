import { AuthSettings } from "@outer-pale/chassis-http";
import Type from "typebox";
import type { AuthorizeConfig } from "./types.ts";

/** The service's settings. `auth` is where tokens are checked: edge-auth's issuer and key set. */
export const Config = Type.Object({
  auth: AuthSettings,
});

/** The `iss` of every internal token (D-06). */
export const DEFAULT_EDGE_ISSUER = "http://edge-auth:8080";

/** The settings of `authorize`, with the defaults of REQ-5.7 (RS256, client `setpiece-edge`, A4 and A16). */
export function authorizeConfig(overrides: Partial<AuthorizeConfig> & Pick<AuthorizeConfig, "keycloakIssuer">): AuthorizeConfig {
  return {
    edgeClientId: "setpiece-edge",
    keycloakAlgs: ["RS256"],
    edgeIssuer: DEFAULT_EDGE_ISSUER,
    ...overrides,
  };
}
