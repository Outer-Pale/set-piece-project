import type { RouteDeclaration } from "@outer-pale/chassis-http";
import { listPeople, personActive, type Runtime } from "./people.ts";

/** Every route of the service. Only the list reaches Kong; the other takes service callers only. */
export const createRoutes = (runtime: Runtime): RouteDeclaration[] => [listPeople(() => runtime), personActive(() => runtime)];

const notStarted = (): never => {
  throw new Error("people routes used before start-up wired them");
};

/**
 * The route list with nothing behind it, for `chassis openapi export` and `declarations export`, which read
 * only the declarations. `main.ts` serves `createRoutes(runtime)` instead.
 */
export const routes: RouteDeclaration[] = [listPeople(notStarted), personActive(notStarted)];
