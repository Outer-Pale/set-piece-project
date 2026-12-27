import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PERMISSIONS_SCHEMAS_DIR } from "@outer-pale/chassis-authz";
import { ProblemException, problem, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type, { type TSchema } from "typebox";
import { applyDeps, applyStored, validateBeforeStore } from "../apply.ts";
import { db } from "../db.ts";
import { ownsType, platformIndex, tenantOutside } from "../ownership.ts";
import { settleRevoke, storeRelationship } from "../store.ts";

/**
 * A body schema chassis-authz ships in `schemas/bodies/` (D-16): the same file the sender is built against, so the two
 * cannot drift (scripts/authz-contract-check.mjs checks Setpiece's copy). `$schema` is left out because Fastify's
 * validator resolves it as a reference; everything else is used as shipped.
 */
export function bodySchema(file: string): TSchema {
  const schema = JSON.parse(readFileSync(join(PERMISSIONS_SCHEMAS_DIR, "bodies", file), "utf8")) as Record<string, unknown>;
  delete schema["$schema"];
  return schema as TSchema;
}

interface WriteBody {
  readonly object: string;
  readonly relation: string;
  readonly user: string;
  readonly version: number;
}

/** The calling service's name: the token's `sub` is `svc:<name>` on a `callers: "service"` route. */
const callerName = (request: { caller?: { sub?: string } }): string => (request.caller?.sub ?? "").replace(/^svc:/, "");

/** Refuses (403) a caller that does not own the type of `object` (D-20). */
export function requireOwner(request: { caller?: { sub?: string } }, object: string): void {
  const caller = callerName(request);
  if (!ownsType(platformIndex(), caller, object)) {
    throw new ProblemException(problem("forbidden", 403, { detail: `${caller} does not own the type of ${object}` }));
  }
}

/**
 * The write path shared by grants and revokes (D-18, D-20, D-21): refuse a type the calling service does not own or a
 * relationship that names another organisation (403, nothing stored), refuse a grant the model cannot hold (422, nothing stored; M14), store the version in one
 * transaction, then apply the stored op to OpenFGA after commit. 204 when
 * stored, and also when the stored version is already as new or newer.
 */
export function writeRoute(op: "grant" | "revoke", path: string, body: TSchema): RouteDeclaration {
  return {
    method: "POST",
    path,
    auth: "internal",
    callers: "service",
    idempotent: "none",
    acceptsOnBehalfOf: true,
    schema: { body, response: { 204: Type.Null() } },
    handler: async (request, reply) => {
      const { object, relation, user, version } = request.body as WriteBody;
      requireOwner(request, object);
      const key = { object, relation, subject: user };
      const outside = tenantOutside(request.caller?.tenant, key);
      if (outside !== undefined) throw new ProblemException(problem("forbidden", 403, { detail: `${outside} is not the caller's organisation` }));
      // Grants only: OpenFGA deletes a tuple without checking it against the model, so a revoke of a tuple an older
      // model allowed must still go through.
      if (op === "grant") await validateBeforeStore(applyDeps(), request, key);
      await storeRelationship(db(), request, { ...key, version, op });
      await settleRevoke(db(), request, key, await applyStored(applyDeps(), request, key));
      reply.code(204);
      return null;
    },
  };
}

/**
 * `POST /v1/grants`: a grant from the service that owns the object's type, with a service-context token (never through
 * Kong). The body is chassis-authz's `bodies/grants.v1.json`; `onBehalfOf` makes the published event's actor that person.
 */
export const grant = writeRoute("grant", "/v1/grants", bodySchema("grants.v1.json"));
