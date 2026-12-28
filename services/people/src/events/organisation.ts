import { auditType, defineEvent, events } from "@outer-pale/chassis-events";
import Type, { type Static } from "typebox";
import { registration } from "../authz.ts";

/** The organisation aggregate's events. The id is the tenant's id. Its name is Keycloak's, so it is not here. */
export const organisationCreated = defineEvent({
  type: "people.organisation.created.v1",
  aggregate: "organisation",
  kind: "state",
  major: 1,
  rev: 1,
  schema: Type.Object({ id: Type.String(), version: Type.Number() }),
});

/** Something about the organisation changed, such as who its admins are. `permissions` publishes which person and role. */
export const organisationChanged = defineEvent({
  type: "people.organisation.changed.v1",
  aggregate: "organisation",
  kind: "state",
  major: 1,
  rev: 1,
  schema: Type.Object({ id: Type.String(), version: Type.Number() }),
});

/** The audit action of a change to an invite: `people.audit.invite.v1`, permanent once a record carries it. */
export const INVITE_ACTION = "invite";
/** What was done and to which invite. The actor is the admin. The email address stays in Keycloak alone (ADR 0014, note of 25 Dec 2026). */
const InviteAudit = Type.Object({
  action: Type.Union([Type.Literal("send"), Type.Literal("resend"), Type.Literal("cancel")]),
  invite: Type.String(),
  /** On a resend, the invite whose link stopped. */
  replaces: Type.Optional(Type.String()),
});
export type InviteAudit = Static<typeof InviteAudit>;

/**
 * The service's events. `ev.extension` goes to `createDb` (src/db.ts) and `ev.declaration` to `defineService` (src/main.ts).
 * The schema base is part of every event's permanent `ce_dataschema` URL: changing it is a deliberate edit, not a
 * deployment option. `registration.eventsOptions` adds what authz() writes: the refusal audit type and the `permissions`
 * command target (trx.grant's command).
 */
export const ev = events({
  service: "people",
  schemaBase: "https://outer-pale.github.io/set-piece-project",
  aggregates: ["organisation"],
  types: [organisationCreated, organisationChanged],
  ...registration.eventsOptions,
  audits: [
    ...registration.eventsOptions.audits,
    {
      type: auditType("people", INVITE_ACTION, 1),
      major: 1,
      rev: 1,
      schema: { $schema: "https://json-schema.org/draft/2020-12/schema", ...(JSON.parse(JSON.stringify(InviteAudit)) as object) },
    },
  ],
});
