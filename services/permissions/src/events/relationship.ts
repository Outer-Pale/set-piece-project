import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GRANT_COMMAND, PERMISSIONS_SCHEMAS_DIR, refusalAuditType } from "@outer-pale/chassis-authz";
import { defineEvent, events } from "@outer-pale/chassis-events";
import Type from "typebox";

/** A relationship's new state after a grant or a revoke: the tuple, and the version the version store now holds (D-21). */
const Relationship = Type.Object({ object: Type.String(), relation: Type.String(), subject: Type.String(), version: Type.Number() });

/** The relationship aggregate's events on `ev.permissions.relationship` (D-17). Their names are permanent once a record carries them. */
export const relationshipGranted = defineEvent({
  type: "permissions.relationship.granted.v1",
  aggregate: "relationship",
  kind: "state",
  major: 1,
  rev: 1,
  schema: Relationship,
});
export const relationshipRevoked = defineEvent({
  type: "permissions.relationship.revoked.v1",
  aggregate: "relationship",
  kind: "state",
  major: 1,
  rev: 1,
  schema: Relationship,
});

/**
 * The grant command `trx.grant` writes on `cmd.permissions` (D-16, D-17). chassis-authz owns its schema: it is read from
 * the installed package's folder, and scripts/authz-contract-check.mjs fails CI if Setpiece's copy in contracts/permissions differs.
 */
export const grantCommand = {
  type: GRANT_COMMAND,
  major: 1,
  rev: 1,
  schema: JSON.parse(readFileSync(join(PERMISSIONS_SCHEMAS_DIR, GRANT_COMMAND, "1.json"), "utf8")) as Record<string, unknown>,
};

/** The services whose grant commands this one accepts (Pitfall 14). The generator writes it to platform/index.json. */
export const COMMAND_SENDERS = ["people", "sample"] as const;

/**
 * The service's events. `ev.extension` goes to `createDb` (src/db.ts) and `ev.declaration` to `defineService` (src/main.ts).
 * The schema base is part of every event's permanent `ce_dataschema` URL, so it is written here from the Copier answer and
 * has no setting or environment variable: changing it is a deliberate edit, not a deployment option.
 * permissions declares no authz of its own: it checks nothing, and it is the only writer of relationships (AUTHZ-04).
 * It consumes its own command topic as `permissions.commands`, outside a transaction (D-22; src/subscriptions.ts), and a
 * grant on a type the sender does not own is committed with a `permissions.audit.refusal.v1` record (D-20).
 */
export const ev = events({
  service: "permissions",
  schemaBase: "https://outer-pale.github.io/set-piece-project",
  aggregates: ["relationship"],
  types: [relationshipGranted, relationshipRevoked],
  commands: [grantCommand],
  acceptsCommandsFrom: [...COMMAND_SENDERS],
  audits: [refusalAuditType("permissions")],
  subscriptions: [{ subscriber: "permissions.commands", topic: "cmd.permissions", mode: "outsideTransaction", types: [GRANT_COMMAND] }],
});
