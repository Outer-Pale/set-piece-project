import { readFileSync } from "node:fs";
import { OPENFGA_KEY_SECRET } from "@outer-pale/chassis-authz";
import { createOutbound, loadConfig, readPlatformIndex } from "@outer-pale/chassis-core";
import { migrateOptionsFromEnv } from "@outer-pale/chassis-db";
import type { RedriveWiring } from "@outer-pale/chassis-events";
import { useApply } from "./apply.ts";
import { Config } from "./config.ts";
import { openDb } from "./db.ts";
import { usePlatformIndex } from "./ownership.ts";
import { readStored } from "./store.ts";
import { subscriptionsFor } from "./subscriptions.ts";

/**
 * What `chassis events discard` and the redrive command load (`--wiring`, default src/redrive-wiring.ts): the database,
 * built with the events extension, and the handlers a parked record is run through. The settings come from the `DB__*`
 * variables and the `db-password` secret, as in the service's migrate container; nothing here starts the service.
 * The grant handler checks ownership and applies to OpenFGA, so the platform index, the `authz` and `outbound` settings
 * and the OpenFGA key are loaded here as src/main.ts loads them.
 */
export function wiring(): RedriveWiring {
  const { settings, password } = migrateOptionsFromEnv({ service: "permissions", serviceDir: "." });
  const db = openDb({ service: "permissions", settings, password });
  const config = loadConfig({ schema: Config, file: new URL("../config/config.yaml", import.meta.url).pathname, env: process.env });
  usePlatformIndex(readPlatformIndex());
  const outbound = createOutbound({
    targets: { openfga: { url: config.settings.authz.url } },
    settings: config.settings.outbound,
    report: () => undefined,
  });
  const key = readFileSync(`/run/secrets/chassis/${OPENFGA_KEY_SECRET}`, "utf8");
  useApply({ readStored: (ctx, k) => readStored(db, ctx, k), openfga: { outbound, settings: config.settings.authz, key } });
  return { db, handlers: subscriptionsFor().flatMap((s) => s.handlers), close: () => outbound.close() };
}
