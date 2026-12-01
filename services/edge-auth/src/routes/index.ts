import type { RouteDeclaration } from "@outer-pale/chassis-http";

/**
 * Every route of the service. `edge-auth` has no person-facing routes; plan 02-19 adds its
 * `none-internal` routes (`POST /v1/authorize` and the JWKS).
 */
export const routes: RouteDeclaration[] = [];
