import { migrateOptionsFromEnv } from "@outer-pale/chassis-db";
import type { RedriveWiring } from "@outer-pale/chassis-events";
import { openDb } from "./db.ts";
import { subscriptions } from "./subscriptions.ts";

/**
 * What `chassis events discard` and the redrive command load (`--wiring`, default src/redrive-wiring.ts): the database,
 * built with the events extension, and the handlers a parked record is run through. The settings come from the `DB__*`
 * variables and the `db-password` secret, as in the service's migrate container; nothing here starts the service.
 */
export function wiring(): RedriveWiring {
  const { settings, password } = migrateOptionsFromEnv({ service: "permissions", serviceDir: "." });
  return { db: openDb({ service: "permissions", settings, password }), handlers: subscriptions.flatMap((s) => s.handlers) };
}
