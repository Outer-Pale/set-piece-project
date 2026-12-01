import { defineEvent, events } from "@outer-pale/chassis-events";
import Type from "typebox";
import { fixtureAudit, SINK, sinkSchemasDir } from "./fixture.ts";

const State = Type.Object({ id: Type.String(), name: Type.String(), version: Type.Number() });
const Gone = Type.Object({ id: Type.String(), version: Type.Number() });

/** The example aggregate's events. `state` events carry the new state of the row; `deleted` carries what is needed to drop it. */
export const exampleCreated = defineEvent({ type: "sample.example.created.v1", aggregate: "example", kind: "state", major: 1, rev: 1, schema: State });
export const exampleChanged = defineEvent({ type: "sample.example.changed.v1", aggregate: "example", kind: "state", major: 1, rev: 1, schema: State });
export const exampleDeleted = defineEvent({ type: "sample.example.deleted.v1", aggregate: "example", kind: "state", major: 1, rev: 1, schema: Gone });

/**
 * The service's events. `ev.extension` goes to `createDb` (src/db.ts) and `ev.declaration` to `defineService` (src/main.ts).
 * The schema base is part of every event's permanent `ce_dataschema` URL, so it is written here from the Copier answer and
 * has no setting or environment variable: changing it is a deliberate edit, not a deployment option.
 */
export const ev = events({
  service: "sample",
  schemaBase: "https://outer-pale.github.io/set-piece-project",
  aggregates: ["example"],
  audits: [fixtureAudit],
  commandTargets: { [SINK]: { schemasDir: sinkSchemasDir } },
  types: [exampleCreated, exampleChanged, exampleDeleted],
  subscriptions: [
    { subscriber: "sample.example", topic: "ev.sample.example", mode: "inTransaction", types: [exampleCreated.type, exampleChanged.type, exampleDeleted.type] },
  ],
});
