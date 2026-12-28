import type { RouteDeclaration } from "@outer-pale/chassis-http";
import { grant } from "./grants.ts";
import { listHeldObjects, listObjectGrants } from "./list-grants.ts";
import { revoke } from "./revokes.ts";

/**
 * Every route of the service. `chassis openapi export --routes src/routes/index.ts` reads this list.
 * All take service callers only and are never written into kong.yaml (D-18).
 */
export const routes: RouteDeclaration[] = [listObjectGrants, listHeldObjects, grant, revoke];
