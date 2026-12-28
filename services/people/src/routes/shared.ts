import { hkdfSync } from "node:crypto";
import type { Authz } from "@outer-pale/chassis-authz";
import { OutboundDeadline, OutboundUnavailable, UpstreamError } from "@outer-pale/chassis-core";
import { CHASSIS_DEADLINE, decodePageToken, encodePageToken, problem, ProblemException, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type from "typebox";
import { type Keycloak, KeycloakFault } from "../keycloak.ts";

/** What the handlers need, loaded at start-up. */
export interface Runtime {
  keycloak: Keycloak;
  /** The service's Keycloak secret: page tokens are signed with a key derived from it. */
  secret: string;
  authz: Pick<Authz, "can" | "require" | "revoke">;
}

export type Request = Parameters<RouteDeclaration["handler"]>[0];

/** The caller's tenant, and when the answer is due, in epoch ms. */
export function called(request: Request): { tenant: string; deadline: number } {
  const { caller, [CHASSIS_DEADLINE]: deadline } = request as Request & { caller: { tenant: string }; [CHASSIS_DEADLINE]: number };
  return { tenant: caller.tenant, deadline };
}

/**
 * Lets only an admin of the caller's own organisation on, in a session that used two-step sign-in. Every admin route calls
 * this first. Anyone else gets a 403, which is audited; with OpenFGA down the answer is 503. An admin whose session didn't
 * use two-step sign-in gets 403 `two-step-needed` (plan 3.6). edge-auth puts `two-step` in the token's scope when it did.
 */
export async function requireAdmin(request: Request, authz: Pick<Authz, "require">): Promise<void> {
  const { tenant } = called(request);
  await authz.require(request, "can_manage_people", { type: "tenant", id: tenant, tenant });
  if (!request.caller.scope.split(" ").includes("two-step")) {
    throw new ProblemException(problem("two-step-needed", 403, { detail: "Admins need to sign in with two steps." }));
  }
}

/** Runs `ask` for the caller's own tenant, and answers 503 or 504 when Keycloak gives no answer to trust. */
export async function askKeycloak<T>(request: Request, ask: (tenant: string, deadline: number) => Promise<T>): Promise<T> {
  const { tenant, deadline } = called(request);
  try {
    return await ask(tenant, deadline);
  } catch (error) {
    if (error instanceof OutboundDeadline) throw new ProblemException(problem("deadline-exceeded", 504, { retryable: false }));
    if (error instanceof KeycloakFault || error instanceof UpstreamError || error instanceof OutboundUnavailable) {
      request.log.error({ event: "keycloak.fault" }, error.message);
      throw new ProblemException(problem("unavailable", 503, { retryable: true, detail: "Keycloak can't be reached right now." }));
    }
    throw error;
  }
}

export const Id = Type.Object({ id: Type.String({ pattern: "^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$" }) });

export const notSent = () => new ProblemException(problem("email-not-sent", 503, { retryable: true, detail: "The mail server did not take the email." }));

export const PageQuery = Type.Object({
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 500, default: 100 })),
  pageToken: Type.Optional(Type.String()),
});

/**
 * The page of `read`'s items a {@link PageQuery} asks for, in order of id, with a `nextPageToken` when more follow. A bad token
 * is refused before anything is read. `purpose` keeps one list's tokens from another's.
 */
export async function page<T extends { id: string }>(
  request: Request,
  secret: string,
  purpose: string,
  read: () => Promise<T[]>,
): Promise<{ items: T[]; nextPageToken?: string }> {
  const { pageSize = 100, pageToken } = request.query as { pageSize?: number; pageToken?: string };
  const key = Buffer.from(hkdfSync("sha256", secret, "", purpose, 32)).toString("hex");
  const after = pageToken === undefined ? "" : decodePageToken(pageToken, key);
  const rest = (await read()).filter((one) => one.id > after).sort((a, b) => (a.id < b.id ? -1 : 1));
  const items = rest.slice(0, pageSize);
  const last = items.at(-1);
  return { items, ...(last !== undefined && rest.length > items.length ? { nextPageToken: encodePageToken(last.id, key) } : {}) };
}
