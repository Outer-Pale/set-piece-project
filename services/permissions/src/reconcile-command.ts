import { readFileSync } from "node:fs";
import { OPENFGA_KEY_SECRET } from "@outer-pale/chassis-authz";
import { createOutbound, loadConfig, PLATFORM_INDEX_PATH, readPlatformIndex } from "@outer-pale/chassis-core";
import { Config } from "./config.ts";
import { openDb, readDbPassword } from "./db.ts";
import { reconcile } from "./reconcile.ts";

/**
 * `node src/reconcile-command.ts` (skeleton review M13, M15): counts the relationships the version store and OpenFGA
 * disagree on, for every tenant in the platform index, and prints one JSON line. Exit 0 when they all agree, 1 when any
 * disagree, 2 when the check could not be made. Settings, secrets and the platform index (PLATFORM__INDEX, as defineService reads it) load as src/main.ts loads them;
 * nothing here starts the service or writes anything.
 */
let db: ReturnType<typeof openDb> | undefined;
let outbound: ReturnType<typeof createOutbound> | undefined;
try {
  // Inside the try, so a missing setting or secret exits 2 (could not check), never 1 (disagree).
  const { settings } = loadConfig({ schema: Config, file: new URL("../config/config.yaml", import.meta.url).pathname, env: process.env });
  db = openDb({ service: "permissions", settings: settings.db, password: readDbPassword() });
  outbound = createOutbound({ targets: { openfga: { url: settings.authz.url } }, settings: settings.outbound, report: () => undefined });
  const key = readFileSync(`/run/secrets/chassis/${OPENFGA_KEY_SECRET}`, "utf8");
  const result = await reconcile(db, { outbound, settings: settings.authz, key }, readPlatformIndex({ path: process.env["PLATFORM__INDEX"] ?? PLATFORM_INDEX_PATH }).tenants);
  const line = { event: "permissions.reconcile", checked: result.checked, mismatches: result.mismatches.length, details: result.mismatches };
  process.stdout.write(`${JSON.stringify(line)}\n`);
  process.exitCode = result.mismatches.length === 0 ? 0 : 1;
} catch (error) {
  process.stderr.write(`${JSON.stringify({ event: "permissions.reconcile_failed", error: String(error) })}\n`);
  process.exitCode = 2;
} finally {
  await outbound?.close();
  await db?.destroy();
}
