import { existsSync } from "node:fs";
import type { PlatformIndex } from "@outer-pale/chassis-core";
import type { EventsSubscription, OutsideHandler } from "@outer-pale/chassis-events";
import { recordCommand } from "./events/commands.ts";

/**
 * The topics this service subscribes to, each with its handlers. The service owns this file: a recopy of the template keeps it.
 * A subscription added here also needs its entry in `events({ subscriptions })` (src/events/example.ts), so the platform
 * generates the service's Kafka user and its inbox. A service with no subscription connects to nothing.
 */

/** sample-sink's own contract schemas (the command's schema lives with the receiver): in the image at /app/contracts, else two folders above the service. */
const inImage = new URL("../contracts/sample-sink/schemas", import.meta.url).pathname;
const schemas = existsSync(inImage) ? inImage : new URL("../../../contracts/sample-sink/schemas", import.meta.url).pathname;

const TOPIC = "cmd.sample-sink";

/** The fixture handler has no effect of its own: it runs outside a transaction and records success with `commit()` (E7-C-9). */
const record: OutsideHandler = async ({ commit }) => {
  await commit();
};

/**
 * `platformIndex` carries the declared senders the consumer's command check enforces; `cmd.` topics need it (P-13), and
 * `defineService` already refuses to start without it. The redrive wiring only needs the handlers, so it passes none.
 */
export function subscriptionsFor(platformIndex?: PlatformIndex): EventsSubscription[] {
  return [
    {
      subscriber: "sample-sink.commands",
      topics: [TOPIC],
      ...(platformIndex === undefined ? {} : { platformIndex }),
      handlers: [{ mode: "outsideTransaction", topic: TOPIC, type: recordCommand.type, schemas, handle: record }],
    },
  ];
}
