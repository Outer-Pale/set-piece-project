import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compose } from "../authz/harness.ts";

// Shared by the S5 drill files (plan 06-11). scripts/failure-drill runs each file three times, once per phase, against the
// running stack (AUTHZ_TARGET=host): `before` with the dependency up, `down` while it is stopped, `held` once it has been
// down for the step's hold (skeleton review M23), `up` once it is healthy again. A phase passes what later phases need through files in DRILL_STATE, the drill's scratch folder.

export type Phase = "before" | "down" | "held" | "up";
export const PHASE = (process.env.DRILL_PHASE ?? "before") as Phase;
const STATE = process.env.DRILL_STATE ?? join(process.cwd(), ".drill-state");

export function save(name: string, value: unknown): void {
  mkdirSync(STATE, { recursive: true });
  writeFileSync(join(STATE, `${name}.json`), JSON.stringify(value));
}
export const load = <T>(name: string): T => JSON.parse(readFileSync(join(STATE, `${name}.json`), "utf8")) as T;

/** The services with a database: each reports not ready while Postgres is down. */
export const DB_SERVICES = ["people", "permissions", "sample", "sample-sink"];

/** The service's own /readyz status, asked from inside its container (no service publishes a port); 0 when it cannot be asked. */
export function readyz(service: string): number {
  const js = 'fetch("http://127.0.0.1:8080/readyz").then((r)=>process.stdout.write(String(r.status)),()=>process.stdout.write("0"))';
  const r = compose(["exec", "-T", service, "/nodejs/bin/node", "-e", js]);
  return r.status === 0 ? Number(r.stdout.trim()) : 0;
}

/** The container's id, restart count and start time: the same three after `up` show it recovered without a restart. */
export function container(service: string): string {
  const id = compose(["ps", "-q", service]).stdout.trim();
  if (id === "") throw new Error(`${service} has no container`);
  return execFileSync("docker", ["inspect", "-f", "{{.Id}} {{.RestartCount}} {{.State.StartedAt}}", id], { encoding: "utf8" }).trim();
}

/** A quoted SQL list of ids. The ids are UUIDs this run made, never input. */
export const sqlList = (ids: string[]) => ids.map((i) => `'${i}'`).join(",");
