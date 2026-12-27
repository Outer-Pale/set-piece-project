import type { PlatformIndex } from "@outer-pale/chassis-core";
import { GRANT_COMMAND, PERMISSIONS_SCHEMAS_DIR, REFUSAL_ACTION } from "@outer-pale/chassis-authz";
import { messageContext, type EventsSubscription, type OutsideHandler } from "@outer-pale/chassis-events";
import { applyDeps, applyStored, validateBeforeStore } from "./apply.ts";
import { db } from "./db.ts";
import { ownsType, platformIndex, tenantOutside } from "./ownership.ts";
import { settleRevoke, storeRelationship } from "./store.ts";

/**
 * The topics this service subscribes to, each with its handlers. The service owns this file: a recopy of the template keeps it.
 * A subscription added here also needs its entry in `events({ subscriptions })` (src/events/relationship.ts), so the platform
 * generates the service's Kafka user and its inbox.
 */

export const SUBSCRIBER = "permissions.commands";
const TOPIC = "cmd.permissions";

/** The grant command as chassis-authz `trx.grant` writes it; the consumer has checked it against the schema before this runs. */
interface GrantCommand {
  readonly object: string;
  readonly relation: string;
  readonly user: string;
  readonly version: number;
}

/**
 * The outbox path of a grant (D-20, D-22; design-checkpoint 4.2 "outsideTransaction mode"). It runs with no transaction
 * open, after the chassis checks (sender, type, schema, inbox) and under the key's session lock.
 *
 * - A sender that does not own the object's type (by the stamped `ce_source`, an exact `ownedTypes` lookup), or a
 *   relationship that names an organisation other than the envelope's `tenantid`, is refused:
 *   the record is committed with a `permissions.audit.refusal.v1` record and nothing is stored or applied. A refusal is not
 *   a failure, so it is neither parked nor reported, and no final-refusal marker is needed (nothing is thrown).
 * - A relationship the model cannot hold is refused before anything is stored (M14): validateBeforeStore throws 422
 *   `relationship-invalid` marked final, so the chassis records the message as handled, neither parked nor retried.
 * - Otherwise the same store and apply as `POST /v1/grants` (src/store.ts, src/apply.ts): the version-guarded store in
 *   one transaction with the record's actor (the person, with claims `{"via": ce_source}`, D-23), then the stored op
 *   applied to OpenFGA, and only then `commit(connection)`. A failed apply throws before `commit`, so no inbox row is
 *   written and the record is parked; the retry timer and redrive run it again through the same handler (D-24).
 */
export const handleGrant: OutsideHandler = async ({ message, connection, commit }) => {
  const { envelope } = message;
  const command = message.data as GrantCommand;
  const key = { object: command.object, relation: command.relation, subject: command.user };
  const outside = tenantOutside(envelope.tenantid, key);
  const reason = !ownsType(platformIndex(), envelope.source, command.object)
    ? `type not owned by ${envelope.source}`
    : outside === undefined
      ? undefined
      : `${outside} is not the caller's organisation`;
  if (reason !== undefined) {
    await commit(connection, {
      audit: {
        action: REFUSAL_ACTION,
        payload: { action: "grant", object: command.object, reason },
      },
    });
    return;
  }
  const ctx = messageContext(envelope);
  await validateBeforeStore(applyDeps(), ctx, key);
  await storeRelationship(db(), ctx, { ...key, version: command.version, op: "grant" });
  await settleRevoke(db(), ctx, key, await applyStored(applyDeps(), ctx, key));
  await commit(connection);
};

/**
 * `platformIndex` carries the declared senders the consumer's command check enforces; `cmd.` topics need it (P-13). The
 * redrive wiring only needs the handlers, so it passes none.
 */
export function subscriptionsFor(index?: PlatformIndex): EventsSubscription[] {
  return [
    {
      subscriber: SUBSCRIBER,
      topics: [TOPIC],
      ...(index === undefined ? {} : { platformIndex: index }),
      handlers: [{ mode: "outsideTransaction", topic: TOPIC, type: GRANT_COMMAND, schemas: PERMISSIONS_SCHEMAS_DIR, handle: handleGrant }],
    },
  ];
}
