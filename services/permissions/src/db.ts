import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Lifecycle } from "@outer-pale/chassis-core";
import { createDb, DB_PASSWORD_SECRET, defineAggregate, type Db, type DbSettings } from "@outer-pale/chassis-db";
import type { DB } from "./db-types.ts";
import { ev } from "./events/relationship.ts";

/**
 * The relationship aggregate: `trx.change(relationships, id, version, ...)` checks and bumps `relationships.version`, which
 * numbers `ev.permissions.relationship` (D-21). The version store itself is the `relationship_version` table.
 */
export const relationships = defineAggregate({ type: "relationship", table: "relationships" });

let current: Db<DB> | undefined;

/**
 * Opens the service's database as `<db>_app` and makes it the one `db()` returns. It carries the events extension, so a
 * transaction has `trx.publish` and a create, change or delete without an event fails at commit. `/readyz` fails while the
 * database is down or a migration shipped in the image has not been applied (the `<service>-migrate`
 * container applies them; a service never migrates on start-up).
 */
export function openDb(opts: { service: string; settings: DbSettings; password: string; lifecycle?: Lifecycle }): Db<DB> {
  current = createDb<DB>({
    service: opts.service,
    settings: opts.settings,
    password: opts.password,
    extensions: [ev.extension],
    ...(opts.lifecycle === undefined ? {} : { lifecycle: opts.lifecycle }),
    migrations: { serviceDir: new URL("..", import.meta.url).pathname },
  });
  return current;
}

/** The database the routes use. Routes are declared before the database exists, so they look it up when a request arrives. */
export function db(): Db<DB> {
  if (current === undefined) throw new Error("the database is not open: call openDb() before serving requests");
  return current;
}

/** Reads the database password the platform mounts for this service. */
export function readDbPassword(secretsRoot = "/run/secrets/chassis"): string {
  return readFileSync(join(secretsRoot, DB_PASSWORD_SECRET), "utf8");
}

