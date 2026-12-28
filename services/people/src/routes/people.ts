import { hkdfSync } from "node:crypto";
import type { Authz } from "@outer-pale/chassis-authz";
import { OutboundDeadline, OutboundUnavailable, UpstreamError } from "@outer-pale/chassis-core";
import { CHASSIS_DEADLINE, decodePageToken, encodePageToken, problem, ProblemException, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type from "typebox";
import { type Keycloak, KeycloakFault, type Member } from "../keycloak.ts";

/** What the handlers need, loaded at start-up. */
export interface Runtime {
  keycloak: Keycloak;
  /** The service's Keycloak secret: page tokens are signed with a key derived from it. */
  secret: string;
  authz: Pick<Authz, "can">;
}

type Request = Parameters<RouteDeclaration["handler"]>[0];

const PERSON_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const Person = Type.Object({
  id: Type.String(),
  name: Type.Optional(Type.String()),
  email: Type.Optional(Type.String()),
});

/** The person as others may see them: no username, and no name or email when Keycloak holds none. */
function person({ id, firstName, lastName, email }: Member): { id: string; name?: string; email?: string } {
  const name = [firstName, lastName].map((part) => part?.trim()).filter(Boolean).join(" ");
  return { id, ...(name === "" ? {} : { name }), ...(email ? { email } : {}) };
}

/** Runs `ask` for the caller's own tenant, and answers 503 or 504 when Keycloak gives no answer to trust. */
async function askKeycloak<T>(request: Request, ask: (tenant: string, deadline: number) => Promise<T>): Promise<T> {
  const { caller, [CHASSIS_DEADLINE]: deadline } = request as Request & { caller: { tenant: string }; [CHASSIS_DEADLINE]: number };
  try {
    return await ask(caller.tenant, deadline);
  } catch (error) {
    if (error instanceof OutboundDeadline) throw new ProblemException(problem("deadline-exceeded", 504, { retryable: false }));
    if (error instanceof KeycloakFault || error instanceof UpstreamError || error instanceof OutboundUnavailable) {
      request.log.error({ event: "keycloak.fault" }, error.message);
      throw new ProblemException(problem("unavailable", 503, { retryable: true, detail: "People can't be looked up right now." }));
    }
    throw error;
  }
}

/**
 * `GET /v1/people`: the active people of the caller's organisation, in order of id. Every signed-in person may see them
 * (the plan's assumption, 25 Dec 2026). `nextPageToken` is there when more people follow. There is no search: the caller
 * reads the list and searches it, so what someone types never reaches a URL, a log or a trace.
 */
export const listPeople = (runtime: () => Runtime): RouteDeclaration => ({
  method: "GET",
  path: "/v1/people",
  auth: "internal",
  callers: "person",
  schema: {
    query: Type.Object({
      pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 500, default: 100 })),
      pageToken: Type.Optional(Type.String()),
    }),
    response: { 200: Type.Object({ items: Type.Array(Person), nextPageToken: Type.Optional(Type.String()) }) },
  },
  handler: async (request) => {
    const { pageSize = 100, pageToken } = request.query as { pageSize?: number; pageToken?: string };
    const { keycloak, secret } = runtime();
    const key = Buffer.from(hkdfSync("sha256", secret, "", "people page token", 32)).toString("hex");
    const after = pageToken === undefined ? "" : decodePageToken(pageToken, key);
    const members = await askKeycloak(request, (tenant, deadline) => keycloak.members(tenant, deadline));
    const rest = members.filter((m) => m.enabled && m.id > after).sort((a, b) => (a.id < b.id ? -1 : 1));
    const items = rest.slice(0, pageSize).map(person);
    const last = items.at(-1);
    return { items, ...(last !== undefined && rest.length > items.length ? { nextPageToken: encodePageToken(last.id, key) } : {}) };
  },
});

/**
 * `GET /v1/people/me`: whether the caller is an admin of their organisation, so the app knows whether to show the admin
 * pages. It protects nothing: each admin route makes its own check. With OpenFGA down it answers 503, never "no".
 */
export const me = (runtime: () => Runtime): RouteDeclaration => ({
  method: "GET",
  path: "/v1/people/me",
  auth: "internal",
  callers: "person",
  schema: { response: { 200: Type.Object({ admin: Type.Boolean() }) } },
  handler: async (request) => {
    const { tenant } = (request as Request & { caller: { tenant: string } }).caller;
    return { admin: await runtime().authz.can(request, "can_manage_people", { type: "tenant", id: tenant, tenant }) };
  },
});

/**
 * `GET /v1/people/{id}/active`: whether this id is an active person of the calling service's tenant, and nothing else.
 * For services only, so never through Kong. An id that cannot be a person's is `false` without a call to Keycloak.
 */
export const personActive = (runtime: () => Runtime): RouteDeclaration => ({
  method: "GET",
  path: "/v1/people/{id}/active",
  auth: "internal",
  callers: "service",
  schema: {
    params: Type.Object({ id: Type.String() }),
    response: { 200: Type.Object({ active: Type.Boolean() }) },
  },
  handler: async (request) => {
    const { id } = request.params as { id: string };
    if (!PERSON_ID.test(id)) return { active: false };
    const member = await askKeycloak(request, (tenant, deadline) => runtime().keycloak.member(tenant, id, deadline));
    return { active: member?.enabled === true };
  },
});
