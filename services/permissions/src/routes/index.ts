import type { RouteDeclaration } from "@outer-pale/chassis-http";

/**
 * Every route of the service. `chassis openapi export --routes src/routes/index.ts` reads this list.
 * `POST /v1/grants` and `POST /v1/revokes` (service callers only, never in kong.yaml) come with the write path (05-25).
 */
export const routes: RouteDeclaration[] = [];
