import { existsSync } from "node:fs";
import type { EventsSubscription } from "@outer-pale/chassis-events";
import { exampleChanged, exampleCreated, exampleDeleted } from "./events/example.ts";
import { onHandled } from "./testing/faults.ts";

/**
 * The topics this service subscribes to, each with its handlers. The service owns this file: a recopy of the template keeps it.
 * A subscription added here also needs its entry in `events({ subscriptions })` (src/events/example.ts), so the platform
 * generates the service's Kafka user and its inbox. A service with no subscription connects to nothing.
 */

/** sample's own contract schemas: copied into the image at /app/contracts, and in the repository two folders above the service. */
const inImage = new URL("../contracts/sample/schemas", import.meta.url).pathname;
const schemas = existsSync(inImage) ? inImage : new URL("../../../contracts/sample/schemas", import.meta.url).pathname;

const TOPIC = "ev.sample.example";

export const subscriptions: EventsSubscription[] = [
  {
    subscriber: "sample.example",
    topics: [TOPIC],
    // The handler has no effect of its own: with testing.faults on it records the record (T-1) and applies the fault the name asks for.
    handlers: [exampleCreated, exampleChanged, exampleDeleted].map((e) => ({ topic: TOPIC, type: e.type, schemas, handle: onHandled })),
  },
];
