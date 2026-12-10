// Test only (plan 05-28): every service reads its secrets from the fixed directory /run/secrets/chassis, as the container
// mounts them. Two services run as processes on one machine need different files there (each its own db-password and
// kafka-password), so this preload, passed with --import, reads /run/secrets/chassis/<name> from E2E_SECRETS/<name>
// instead. No service code changes.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const dir = process.env["E2E_SECRETS"];
const ROOT = "/run/secrets/chassis/";
if (dir) {
  const move = (p) => (typeof p === "string" && p.startsWith(ROOT) ? `${dir}/${p.slice(ROOT.length)}` : p);
  const readFileSync = fs.readFileSync;
  fs.readFileSync = (p, ...rest) => readFileSync(move(p), ...rest);
  const readFile = fs.promises.readFile;
  fs.promises.readFile = (p, ...rest) => readFile(move(p), ...rest);
  const readdirSync = fs.readdirSync;
  fs.readdirSync = (p, ...rest) => readdirSync(move(p), ...rest);
  const existsSync = fs.existsSync;
  fs.existsSync = (p) => existsSync(move(p));
  syncBuiltinESMExports();
}
