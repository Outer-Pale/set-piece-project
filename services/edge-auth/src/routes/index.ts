import type { RouteDeclaration } from "@outer-pale/chassis-http";
import type { PublicJwk } from "../keys.ts";
import { createThrottle } from "../service-token.ts";
import type { Deps } from "../types.ts";
import { authorizeRoute } from "./authorize.ts";
import { jwksRoute } from "./jwks.ts";
import { serviceTokensRoute } from "./service-tokens.ts";

/** What the handlers need, loaded at start-up. */
export interface Runtime {
  deps: Deps;
  publicJwk: PublicJwk;
  /** Service name to client secret (D-28). Empty when no service calls another. */
  clientSecrets?: ReadonlyMap<string, string>;
}

/** Every route of the service: all are `none-internal` (edge-auth issues the tokens), and none reaches Kong (REQ-5.5). */
export const createRoutes = (runtime: Runtime): RouteDeclaration[] => {
  const throttle = createThrottle();
  return [
    authorizeRoute(runtime),
    jwksRoute(runtime),
    serviceTokensRoute(() => ({ ...runtime.deps, clientSecrets: runtime.clientSecrets ?? new Map(), throttle })),
  ];
};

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
