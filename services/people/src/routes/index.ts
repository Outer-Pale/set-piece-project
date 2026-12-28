import type { RouteDeclaration } from "@outer-pale/chassis-http";
import { cancelInvite, listInvites, resendInvite, sendInvite } from "./invites.ts";
import { deactivate, listMembers, makeAdmin, member, reactivate, removeAdmin, resetPassword } from "./members.ts";
import { listPeople, me, personActive } from "./people.ts";
import type { Runtime } from "./shared.ts";

const make = [listPeople, me, personActive, listInvites, sendInvite, resendInvite, cancelInvite, listMembers, member, deactivate, reactivate, makeAdmin, removeAdmin, resetPassword];

/** Every route of the service. All reach Kong but `personActive`, which takes service callers only. */
export const createRoutes = (runtime: Runtime): RouteDeclaration[] => make.map((route) => route(() => runtime));

const notStarted = (): never => {
  throw new Error("people routes used before start-up wired them");
};

/**
 * The route list with nothing behind it, for `chassis openapi export` and `declarations export`, which read
 * only the declarations. `main.ts` serves `createRoutes(runtime)` instead.
 */
export const routes: RouteDeclaration[] = make.map((route) => route(notStarted));
