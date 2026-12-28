import type { RouteDeclaration } from "@outer-pale/chassis-http";
import Type from "typebox";
import type { Member } from "../keycloak.ts";
import { askKeycloak, called, page, PageQuery, type Runtime } from "./shared.ts";

const PERSON_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const Person = Type.Object({
  id: Type.String(),
  name: Type.Optional(Type.String()),
  email: Type.Optional(Type.String()),
});

/** A first and last name as one, or nothing when there is neither. */
export function fullName({ firstName, lastName }: Pick<Member, "firstName" | "lastName">): { name?: string } {
  const name = [firstName, lastName].map((part) => part?.trim()).filter(Boolean).join(" ");
  return name === "" ? {} : { name };
}

/** The person as others may see them: no username, and no name or email when Keycloak holds none. */
export function person(member: Member): { id: string; name?: string; email?: string } {
  return { id: member.id, ...fullName(member), ...(member.email ? { email: member.email } : {}) };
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
    query: PageQuery,
    response: { 200: Type.Object({ items: Type.Array(Person), nextPageToken: Type.Optional(Type.String()) }) },
  },
  handler: async (request) => {
    const { keycloak, secret } = runtime();
    return page(request, secret, "people page token", async () => {
      const members = await askKeycloak(request, (tenant, deadline) => keycloak.members(tenant, deadline));
      return members.filter((m) => m.enabled).map(person);
    });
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
    const { tenant } = called(request);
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
