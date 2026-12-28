import { hkdfSync } from "node:crypto";
import { decodePageToken, encodePageToken, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type, { type TSchema } from "typebox";
import { db } from "../db.ts";
import { listGrants, listHeld, type GrantCursor } from "../store.ts";
import { bodySchema, requireOwner } from "./grants.ts";

const DEFAULT_PAGE_SIZE = 100;
const MAX_PAGE_SIZE = 500;

let pageTokenKey: string | undefined;

/** Sets the key page tokens are signed with, derived from the service's database password so it needs no secret of its own. */
export function usePageTokenKey(dbPassword: string): void {
  pageTokenKey = Buffer.from(hkdfSync("sha256", dbPassword, "", "permissions page token", 32)).toString("base64url");
}

function key(): string {
  if (pageTokenKey === undefined) throw new Error("the page token key is not set: call usePageTokenKey() before serving requests");
  return pageTokenKey;
}

/** The names as the grant body spells them, so what can be granted can be listed. */
const { object: ObjectName, relation: Relation, user: User } = (bodySchema("grants.v1.json") as unknown as { properties: Record<"object" | "relation" | "user", TSchema> }).properties;
const Page = {
  pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE })),
  pageToken: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })),
};

/**
 * `GET /v1/grants?object=<type>:<id>`: who holds a relationship to one object, for the service that owns the object's type
 * and no other (403), with a service-context token (never through Kong). The items are the grants in the version store, each
 * relation as it was granted (`owner`, `viewer`), not what the model derives from it (`can_read`). Someone whose revoke
 * OpenFGA has not applied yet is still listed, because they still have access; the same revoke again removes them. An object
 * with none, one that does not exist and one of another tenant all give an empty list. Who may see the list is the
 * calling service's decision (ADR 0022, note of 25 December 2026: owners only), since the call names no person.
 */
export const listObjectGrants: RouteDeclaration = {
  method: "GET",
  path: "/v1/grants",
  auth: "internal",
  callers: "service",
  schema: {
    query: Type.Object({
      object: ObjectName,
      ...Page,
    }),
    response: {
      200: Type.Object({
        items: Type.Array(Type.Object({ relation: Type.String(), user: Type.String() })),
        nextPageToken: Type.Optional(Type.String()),
      }),
    },
  },
  handler: async (request) => {
    const { object, pageSize = DEFAULT_PAGE_SIZE, pageToken } = request.query as { object: string; pageSize?: number; pageToken?: string };
    requireOwner(request, object);
    const after = pageToken === undefined ? undefined : (JSON.parse(decodePageToken(pageToken, key())) as GrantCursor);
    // One more than the page, to know whether another follows.
    const rows = await listGrants(db(), request, object, pageSize + 1, after);
    const page = rows.slice(0, pageSize);
    const last = page.at(-1);
    return {
      items: page.map((r) => ({ relation: r.relation, user: r.subject })),
      ...(rows.length > pageSize && last !== undefined ? { nextPageToken: encodePageToken(JSON.stringify(last), key()) } : {}),
    };
  },
};

/**
 * `GET /v1/grants/held?user=user:<id>&relation=<relation>&type=<type>`: the objects of one type a person holds a relation on,
 * for the service that owns the type and no other (403), with a service-context token (never through Kong). The other way
 * round from {@link listObjectGrants}, and by its rules: what is in force in the version store, someone whose revoke OpenFGA
 * has not applied yet included. It may name an object its service has deleted since, because deleting one revokes nothing.
 * Who may see the list is the calling service's decision (ADR 0022, note of 25 December 2026: an organisation admin).
 */
export const listHeldObjects: RouteDeclaration = {
  method: "GET",
  path: "/v1/grants/held",
  auth: "internal",
  callers: "service",
  schema: {
    query: Type.Object({ user: User, relation: Relation, type: Type.String({ minLength: 1, maxLength: 254, pattern: "^[^:#@\\s]+$" }), ...Page }),
    response: { 200: Type.Object({ items: Type.Array(Type.Object({ object: Type.String() })), nextPageToken: Type.Optional(Type.String()) }) },
  },
  handler: async (request) => {
    const { user, relation, type, pageSize = DEFAULT_PAGE_SIZE, pageToken } = request.query as { user: string; relation: string; type: string; pageSize?: number; pageToken?: string };
    requireOwner(request, type);
    const after = pageToken === undefined ? undefined : decodePageToken(pageToken, `held ${key()}`);
    const objects = await listHeld(db(), request, { type, relation, subject: user }, pageSize + 1, after);
    const page = objects.slice(0, pageSize);
    const last = page.at(-1);
    return {
      items: page.map((object) => ({ object })),
      ...(objects.length > pageSize && last !== undefined ? { nextPageToken: encodePageToken(last, `held ${key()}`) } : {}),
    };
  },
};
