import type { RouteDeclaration } from "@outer-pale/chassis-http";
import type { PublicJwk } from "../keys.ts";
import type { Deps } from "../types.ts";
import { authorizeRoute } from "./authorize.ts";
import { jwksRoute } from "./jwks.ts";

/** What the handlers need, loaded at start-up. */
export interface Runtime {
  deps: Deps;
  publicJwk: PublicJwk;
}

/** Every route of the service: both are `none-internal` (edge-auth issues the tokens), and neither reaches Kong (REQ-5.5). */
export const createRoutes = (runtime: Runtime): RouteDeclaration[] => [authorizeRoute(runtime), jwksRoute(runtime)];

const notStarted = (): never => {
  throw new Error("edge-auth routes used before start-up wired them");
};

/**
 * The route list with nothing behind it, for `chassis openapi export` and `declarations export`, which read
 * only the declarations. `main.ts` serves `createRoutes(runtime)` instead.
 */
export const routes: RouteDeclaration[] = createRoutes({
  get deps(): Deps {
    return notStarted();
  },
  get publicJwk(): PublicJwk {
    return notStarted();
  },
});
