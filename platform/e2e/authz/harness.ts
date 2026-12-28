import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, randomUUID, sign } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { request as httpsRequest } from "node:https";
import { createServer as createTcpServer, connect, type Server as TcpServer, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { mintAccessToken, startTestJwks, type TestJwks } from "@outer-pale/chassis-testing";
import { COMPOSE, HOST, ON_HOST, RUN } from "./target.ts";

// The CI authz job's harness (plan 05-28; CONTEXT D-04; RESEARCH Pattern 8). The infrastructure is the test-only stand-in
// platform/chain/ci/compose.chain.yaml (Postgres, Kafka, Connect with sample's and permissions' connectors, OpenFGA with
// the store fga-init made from the real fga/fga.mod). edge-auth, permissions and sample run as Node processes on the
// runner, started from their own entry files (ADR 0002), with no Kong: a person's token goes through edge-auth's
// /v1/authorize as Kong's pre-function would send it (the 02-30 pattern). Failures are injected here, never in product code:
// sample reaches permissions through a TCP proxy the tests can make refuse, and OpenFGA through a recorder.
// With AUTHZ_TARGET=host (plan 05-30, scripts/authz-check) the same tests run against the real stack instead: see
// startHostStack below and target.ts.

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export const ROOT = here("../../../");
const WORK = `${ROOT}.work/authz/`;
const CI = `${ROOT}platform/chain/ci/`;
const SECRETS = `${CI}.secrets/`;
const LISTEN_PORT = here("../fixtures/listen-port.mjs");
const SECRETS_ROOT = here("../fixtures/secrets-root.mjs");

/** Published by compose.chain.yaml on 127.0.0.1. Kafka is reached as kafka:9092 (the job maps the name in /etc/hosts). */
const POSTGRES_PORT = "5432";
const OPENFGA_URL = "http://127.0.0.1:18080";

const KEYCLOAK_ISSUER = "http://localhost:8080/realms/setpiece";
const EDGE_ISSUER = "http://edge-auth:8080";

/** Two tenants: the development tenant of deploy/tenants.yaml, and a second one only this test knows. */
export const TENANT_A = { alias: "dev", id: "6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90" };
export const TENANT_B = { alias: "other", id: "3b1d2c4e-8f5a-4c6b-9e7d-1a2b3c4d5e6f" };

export interface Person {
  sub: string;
  tenant: { alias: string; id: string };
}

/** A fresh person (new sub each call), so a test's refusals and grants never meet another test's. */
/** On the host, a test user of the tenant instead (see hostPerson). */
export const person = (tenant: Person["tenant"]): Person => (ON_HOST ? hostPerson(tenant) : { sub: randomUUID(), tenant });

export function compose(args: string[], input?: string): { stdout: string; stderr: string; status: number | null } {
  const r = spawnSync(COMPOSE, args, { input, encoding: "utf8", timeout: 300_000, maxBuffer: 64 * 1024 * 1024 });
  return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", status: r.status };
}

/**
 * Runs SQL as the superuser in Postgres; one value per line, no headers. In CI over the stand-in's local socket; on the host
 * over TCP inside the postgres container, the password going from its secret file into PGPASSWORD there and never out here
 * (as scripts/chain-check does).
 */
export function psql(db: string, sql: string): string {
  const args = ON_HOST
    ? [
        "exec", "-T", "postgres", "sh", "-c",
        'PGPASSWORD=$(cat "$0") exec psql -X -q -t -A -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$1" -d "$2"',
        HOST.pgSuperuserSecret(), HOST.pgSuperuser(), db,
      ]
    : ["exec", "-T", "postgres", "psql", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db];
  const r = compose(args, sql);
  if (r.status !== 0) throw new Error(`psql on ${db} failed (${r.status}): ${r.stderr}`);
  return r.stdout.trim();
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const secret = (name: string) => readFileSync(`${SECRETS}${name}`, "utf8");

/** One service's /run/secrets/chassis, as its Compose entry mounts it (read through fixtures/secrets-root.mjs). */
function secretsDir(name: string, files: Record<string, string>): string {
  const dir = `${WORK}secrets/${name}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [target, source] of Object.entries(files)) {
    mkdirSync(`${dir}/${target}`.replace(/\/[^/]+$/, ""), { recursive: true });
    copyFileSync(`${SECRETS}${source}`, `${dir}/${target}`);
  }
  return dir;
}

/** The ids fga-init wrote to generated/fga.env (the key link to the real store and model). */
function fgaEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(`${ROOT}generated/fga.env`, "utf8").split("\n")) {
    const m = /^(AUTHZ__STORE_ID|AUTHZ__MODEL_ID)=(.+)$/.exec(line.trim());
    if (m) env[m[1] as string] = m[2] as string;
  }
  if (!env["AUTHZ__STORE_ID"] || !env["AUTHZ__MODEL_ID"]) throw new Error("generated/fga.env has no store or model id: run fga-init first");
  return env;
}

async function freePort(): Promise<number> {
  const s = createHttpServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

export interface Proc {
  name: string;
  /** Absent on the host, where the service is a container and `output` is its Compose log since the stack started. */
  child?: ChildProcess;
  port: number;
  output: string[];
}

/** How many lines of a process's output contain `text`. */
export const countLog = (p: Proc, text: string) => p.output.join("").split("\n").filter((l) => l.includes(text)).length;

/** The event chassis-core's outbound client reports once per opening of a target's breaker (05-06). */
export const BREAKER_OPEN = "chassis.outbound.breaker_open";

/** How many breaker-open reports `p` logged for `target` (one JSON log line each, with the event and the target). */
export const breakerReports = (p: Proc, target: string) =>
  p.output
    .join("")
    .split("\n")
    .filter((l) => l.includes(BREAKER_OPEN) && l.includes(`"target":"${target}"`)).length;

async function startService(dir: string, args: string[], env: Record<string, string>, secrets: string): Promise<Proc> {
  const port = await freePort();
  const output: string[] = [];
  const child = spawn(
    process.execPath,
    ["--import", SECRETS_ROOT, "--import", LISTEN_PORT, "--import", "@outer-pale/chassis-core/register", "src/main.ts", ...args],
    {
      cwd: `${ROOT}services/${dir}`,
      env: { ...process.env, ...env, E2E_PORT: String(port), E2E_SECRETS: secrets },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout?.on("data", (d: Buffer) => output.push(d.toString()));
  child.stderr?.on("data", (d: Buffer) => output.push(d.toString()));
  const deadline = Date.now() + 60_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`${dir} exited ${child.exitCode}:\n${output.join("")}`);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/readyz`)).status === 200) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`${dir} not ready in 60 s:\n${output.join("")}`);
    await sleep(250);
  }
  return { name: dir, child, port, output };
}

/** SIGTERM, so the chassis drains and the Kafka consumer leaves its group; SIGKILL after 25 s. */
async function stop(p: Proc | undefined): Promise<void> {
  const child = p?.child;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const done = new Promise((r) => child.once("exit", r));
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 25_000);
  await done;
  clearTimeout(timer);
}

/** `chassis migrate` for one service, as its `<svc>-migrate` container runs it: as `<db>_owner`, with the owner password. */
function migrate(service: string): void {
  const db = service.replace(/-/g, "_");
  const secrets = secretsDir(`${service}-migrate`, { "db-password": `${db}_owner` });
  const r = spawnSync(
    process.execPath,
    ["--import", SECRETS_ROOT, "node_modules/@outer-pale/chassis-core/bin/chassis.js", "migrate", "--service", "src/main.ts", "--dir", "."],
    {
      cwd: `${ROOT}services/${service}`,
      env: { ...process.env, E2E_SECRETS: secrets, DB__HOST: "127.0.0.1", DB__PORT: POSTGRES_PORT },
      encoding: "utf8",
      timeout: 120_000,
    },
  );
  if (r.status !== 0) throw new Error(`chassis migrate ${service} failed (${r.status}):\n${r.stdout}\n${r.stderr}`);
  process.stdout.write(r.stdout);
}

/**
 * Vitest global setup: run once before every authz file. Migrates sample, permissions and people with their own `chassis
 * migrate`, then puts their generated connectors through connector-up.sh. permissions-connector runs with its dependencies, so
 * Compose waits for Connect to be healthy; sample-connector then runs with --no-deps, because its stand-in dependency
 * `sample-migrate` applies the event tables by hand and would now find them made by the real migration.
 */
export function setup(): void {
  // On the host the services are migrated and their connectors are up already (scripts/up).
  if (ON_HOST) return;
  mkdirSync(WORK, { recursive: true });
  migrate("sample");
  migrate("permissions");
  migrate("people");
  for (const args of [["permissions-connector"], ["people-connector"], ["--no-deps", "sample-connector"]]) {
    const r = compose(["--profile", "authz", "run", "--rm", "-T", ...args]);
    process.stdout.write(r.stdout);
    if (r.status !== 0) throw new Error(`${args.join(" ")} failed (${r.status}):\n${r.stderr}`);
  }
}

/**
 * A TCP proxy in front of permissions: `refuse()` resets every open and new connection, `pass()` forwards again.
 * `connections` counts every connection a client opened to it, refused or not (plan 05-29: once sample's breaker for
 * permissions is open, it stops growing).
 */
export interface Switch {
  port: number;
  readonly connections: number;
  refuse(): void;
  pass(): void;
  close(): Promise<void>;
}

async function startSwitch(upstreamPort: number): Promise<Switch> {
  let refusing = false;
  let connections = 0;
  const open = new Set<Socket>();
  const server: TcpServer = createTcpServer((client) => {
    connections += 1;
    if (refusing) {
      client.resetAndDestroy();
      return;
    }
    const upstream = connect(upstreamPort, "127.0.0.1");
    open.add(client);
    open.add(upstream);
    const drop = () => {
      client.destroy();
      upstream.destroy();
      open.delete(client);
      open.delete(upstream);
    };
    client.on("error", drop).on("close", drop);
    upstream.on("error", drop).on("close", drop);
    client.pipe(upstream).pipe(client);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as AddressInfo).port,
    get connections() {
      return connections;
    },
    refuse() {
      refusing = true;
      for (const s of open) s.resetAndDestroy();
      open.clear();
    },
    pass() {
      refusing = false;
    },
    close: () =>
      new Promise((r) => {
        for (const s of open) s.destroy();
        server.close(() => r());
      }),
  };
}

/**
 * An HTTP pass-through that keeps every request's path and body: in front of OpenFGA, so a test can count checks, and
 * behind the permissions switch, so a test can count and compare the grants and revokes that reached permissions.
 */
export interface Recorder {
  port: number;
  requests: { path: string; body: string }[];
  close(): Promise<void>;
}

async function startRecorder(upstream: string): Promise<Recorder> {
  const requests: Recorder["requests"] = [];
  const server: Server = createHttpServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      requests.push({ path: req.url ?? "", body: body.toString() });
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === "string" && !["host", "connection", "content-length", "transfer-encoding"].includes(k)) headers[k] = v;
      }
      fetch(`${upstream}${req.url}`, { method: req.method ?? "GET", headers, ...(body.length > 0 ? { body } : {}) })
        .then(async (up) => {
          const out: Record<string, string> = {};
          up.headers.forEach((v, k) => {
            if (!["content-length", "content-encoding", "transfer-encoding", "connection"].includes(k)) out[k] = v;
          });
          res.writeHead(up.status, out);
          res.end(Buffer.from(await up.arrayBuffer()));
        })
        .catch(() => {
          res.writeHead(502);
          res.end();
        });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as AddressInfo).port,
    requests,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

export interface Reply {
  status: number;
  headers: Headers;
  body: unknown;
  /** How long sample took to answer, in ms (the request to sample only, not edge-auth's /v1/authorize before it). */
  ms: number;
}

/** A service-context token's claims, as edge-auth's POST /v1/service-tokens mints them (services/edge-auth/src/mint.ts). */
export interface ServiceTokenInput {
  /** `svc:<name>`: both `sub` and `client_id`. */
  sub: string;
  aud: string;
  tenant: string;
}

/** The strong ETag's version (`"3"` → 3), from a reply that set one. */
export function etagVersion(reply: Reply): number {
  const etag = reply.headers.get("etag");
  const m = /^"(\d+)"$/.exec(etag ?? "");
  if (!m) throw new Error(`no strong ETag on the reply (${reply.status}): ${etag}`);
  return Number(m[1]);
}

export interface Stack {
  /**
   * True in CI, where the switch and the recorders see every connection and request. False on the host: there is no proxy
   * in sample's paths there, so `connections` stays 0 and the recorders stay empty, and tests skip what only they can show.
   */
  observesCalls: boolean;
  edge: Proc;
  permissions: Proc;
  sample: Proc;
  /** Between sample and permissions (`uses.permissions.url`): sample → switch → recorder → permissions. */
  permissionsSwitch: Switch;
  /** Every request that reached permissions through the switch (the direct grants and the revokes). */
  permissionsCalls: Recorder;
  /** Between sample and OpenFGA (`authz.url`). */
  openfga: Recorder;
  /** CI only: ids the stand-in people service calls no active colleague. Everyone else is one: no Keycloak runs there. */
  strangers?: Set<string>;
  /** A person's request to sample, through edge-auth's /v1/authorize as Kong would send it. */
  call(who: Person, method: string, route: string, path: string, init?: { body?: unknown; headers?: Record<string, string> }): Promise<Reply>;
  /** Creates an example as `who` (201 expected by the caller); returns the response. */
  create(who: Person, name?: string): Promise<Reply>;
  read(who: Person, id: string): Promise<Reply>;
  /** Shares `id` with `user` (POST /v1/examples/{id}/viewers) at `version`, with a fresh Idempotency-Key. */
  share(who: Person, id: string, user: Person, version: number): Promise<Reply>;
  /** Unshares `user` from `id` (DELETE /v1/examples/{id}/viewers/{user}) with `If-Match: "<version>"` and `key`. */
  unshare(who: Person, id: string, user: Person, version: number, key?: string): Promise<Reply>;
  /** The example's stored version in sample's database (read as the superuser, so row-level security does not hide it). */
  version(id: string): number;
  /**
   * A service-context token signed with edge-auth's own signing key (the one the harness generated for this run; test
   * only), for a caller edge-auth would rightly refuse to mint for, such as a service that declares no `calls`.
   */
  serviceToken(input: ServiceTokenInput): Promise<string>;
  /** A request straight to permissions with a service-context token (not through the switch). */
  callPermissions(token: string, method: string, path: string, body?: unknown): Promise<Reply>;
  /** CI only: permissions' reconcile command against the stand-in, run as the service's process would run it (OP-396). */
  reconcile?(): { status: number | null; stdout: string; stderr: string };
  /** CI only: the real people service, with `env` over its settings (plan 3.2). Everything else asks the stand-in. */
  startPeople?(env: Record<string, string>): Promise<{ call: Stack["call"]; proc: Proc; stop(): Promise<void> }>;
  /** CI only: deletes a tuple straight from OpenFGA, behind permissions' back, to make the store and OpenFGA disagree. */
  deleteTuple?(tuple: { user: string; relation: string; object: string }): Promise<void>;
  stop(): Promise<void>;
}

/** Starts edge-auth, permissions and sample against the stand-in. Each authz test file starts its own and stops it after. */
export async function startStack(): Promise<Stack> {
  if (ON_HOST) return startHostStack();
  mkdirSync(WORK, { recursive: true });
  const fga = fgaEnv();
  const keycloak: TestJwks = await startTestJwks({ alg: "RS256" });

  // Both tenants, for edge-auth's tenant check and for the platform index every service reads.
  const tenantsFile = `${WORK}tenants.yaml`;
  writeFileSync(
    tenantsFile,
    `tenants:\n${[TENANT_A, TENANT_B].map((t) => `  - alias: ${t.alias}\n    id: ${t.id}\n    name: ${t.alias}\n`).join("")}`,
  );
  const index = JSON.parse(readFileSync(`${ROOT}platform/index.json`, "utf8")) as { tenants: string[] };
  index.tenants = [TENANT_A.id, TENANT_B.id];
  const indexFile = `${WORK}index.json`;
  writeFileSync(indexFile, JSON.stringify(index, null, 2));

  const keyPath = `${WORK}edge_auth_signing_key`;
  const edgeKey: KeyObject = generateKeyPairSync("ed25519").privateKey;
  writeFileSync(keyPath, edgeKey.export({ type: "pkcs8", format: "pem" }) as string, { mode: 0o600 });
  const edgeSecrets = secretsDir("edge-auth", { "clients/sample": "client-sample", "clients/people": "client-people" });
  const edge = await startService(
    "edge-auth",
    ["--signing-key-path", keyPath],
    {
      KEYCLOAK_JWKS_URL: keycloak.url,
      KEYCLOAK_ISSUER,
      EDGE_AUTH_ISSUER: EDGE_ISSUER,
      TENANTS_FILE: tenantsFile,
      CLIENTS_FILE: `${ROOT}edge-auth/clients.json`,
      CLIENT_SECRETS_DIR: `${edgeSecrets}/clients`,
      PLATFORM__INDEX: indexFile,
    },
    edgeSecrets,
  );
  const common = {
    AUTH__ISSUER: EDGE_ISSUER,
    AUTH__JWKS_URL: `http://127.0.0.1:${edge.port}/.well-known/jwks.json`,
    DB__HOST: "127.0.0.1",
    DB__PORT: POSTGRES_PORT,
    PLATFORM__INDEX: indexFile,
    ...fga,
  };

  const permissions = await startService(
    "permissions",
    [],
    { ...common, AUTHZ__URL: OPENFGA_URL },
    secretsDir("permissions", { "db-password": "permissions_app", "kafka-password": "svc-permissions", "openfga-key": "openfga-key" }),
  );
  const permissionsCalls = await startRecorder(`http://127.0.0.1:${permissions.port}`);
  const permissionsSwitch = await startSwitch(permissionsCalls.port);
  const openfga = await startRecorder(OPENFGA_URL);
  const strangers = new Set<string>();
  const people: Server = createHttpServer((req, res) => {
    const id = /^\/v1\/people\/([^/]+)\/active$/.exec(req.url ?? "")?.[1] ?? "";
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ active: !strangers.has(id) }));
  });
  await new Promise<void>((r) => people.listen(0, "127.0.0.1", r));
  const sample = await startService(
    "sample",
    [],
    {
      ...common,
      AUTHZ__URL: `http://127.0.0.1:${openfga.port}`,
      USES__PERMISSIONS__URL: `http://127.0.0.1:${permissionsSwitch.port}`,
      USES__PEOPLE__URL: `http://127.0.0.1:${(people.address() as AddressInfo).port}`,
      USES__EDGE_AUTH__URL: `http://127.0.0.1:${edge.port}`,
      // RES-04, finding S-1 (ADR 0020): the permissions target's breaker at S-1's starting values, stated here so the values
      // the breaker test proves are visible in the test, not inherited silently. They equal the chassis defaults; never lower.
      OUTBOUND__PERMISSIONS__BREAKER__THRESHOLD: "0.5",
      OUTBOUND__PERMISSIONS__BREAKER__WINDOW_MS: "10000",
      OUTBOUND__PERMISSIONS__BREAKER__MINIMUM_RPS: "2",
      OUTBOUND__PERMISSIONS__BREAKER__HALF_OPEN_AFTER_MS: "5000",
    },
    secretsDir("sample", {
      "db-password": "sample_app",
      "kafka-password": "svc-sample",
      "openfga-key": "openfga-key",
      "client-secret": "client-sample",
    }),
  );

  const personToken = (who: Person) =>
    mintAccessToken({
      jwks: keycloak,
      iss: KEYCLOAK_ISSUER,
      aud: ["setpiece-edge", "account"],
      claims: {
        sub: who.sub,
        client_id: "setpiece-test",
        azp: "setpiece-test",
        scope: "openid organization",
        organization: { [who.tenant.alias]: { tenant_id: [who.tenant.id] } },
        amr: ["otp"], // everyone here signed in with two steps, as an admin must (plan 3.6)
      },
    });

  const callTo = (service: Proc): Stack["call"] => async (who, method, route, path, init = {}) => {
    const auth = await fetch(`http://127.0.0.1:${edge.port}/v1/authorize`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ authorization: `Bearer ${await personToken(who)}`, route: `${method} ${route}`, method, path }),
    });
    if (auth.status !== 200) throw new Error(`edge-auth refused ${method} ${path}: ${auth.status} ${await auth.text()}`);
    const headers: Record<string, string> = {
      "x-chassis-internal-token": auth.headers.get("x-chassis-internal-token") as string,
      "x-chassis-budget-ms": auth.headers.get("x-chassis-budget-ms") ?? "15000",
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      ...init.headers,
    };
    return send(`http://127.0.0.1:${service.port}${path}`, method, headers, init.body);
  };
  const call = callTo(sample);

  const serviceToken: Stack["serviceToken"] = async (input) => {
    const jwks = (await (await fetch(`http://127.0.0.1:${edge.port}/.well-known/jwks.json`)).json()) as { keys: { kid: string }[] };
    const kid = jwks.keys[0]?.kid;
    if (kid === undefined) throw new Error("edge-auth serves no signing key");
    return signServiceToken(edgeKey, kid, input);
  };

  return {
    observesCalls: true,
    edge,
    permissions,
    sample,
    permissionsSwitch,
    permissionsCalls,
    openfga,
    strangers,
    call,
    ...exampleCalls(call),
    version: (id) => Number(psql("sample", `select version from examples where id = '${id}'`)),
    serviceToken,
    reconcile: () =>
      spawnSync(process.execPath, ["--import", SECRETS_ROOT, "src/reconcile-command.ts"], {
        cwd: `${ROOT}services/permissions`,
        env: { ...process.env, ...common, AUTHZ__URL: OPENFGA_URL, E2E_SECRETS: secretsDir("permissions-reconcile", { "db-password": "permissions_app", "openfga-key": "openfga-key" }) },
        encoding: "utf8",
        timeout: 120_000,
      }),
    async startPeople(env) {
      const proc = await startService(
        "people",
        [],
        {
          ...common,
          AUTHZ__URL: OPENFGA_URL,
          USES__PERMISSIONS__URL: `http://127.0.0.1:${permissions.port}`,
          USES__EDGE_AUTH__URL: `http://127.0.0.1:${edge.port}`,
          ...env,
        },
        secretsDir("people", { "db-password": "people_app", "openfga-key": "openfga-key", "client-secret": "client-people", keycloak_people_secret: "client-people" }),
      );
      return { proc, call: callTo(proc), stop: () => stop(proc) };
    },
    async deleteTuple(tuple) {
      const r = await fetch(`${OPENFGA_URL}/stores/${fga["AUTHZ__STORE_ID"]}/write`, {
        method: "POST",
        headers: { authorization: `Bearer ${secret("openfga-key")}`, "content-type": "application/json" },
        body: JSON.stringify({ deletes: { tuple_keys: [tuple] } }),
      });
      if (r.status !== 200) throw new Error(`OpenFGA delete answered ${r.status}: ${await r.text()}`);
    },
    callPermissions: (token, method, path, body) =>
      send(
        `http://127.0.0.1:${permissions.port}${path}`,
        method,
        {
          "x-chassis-internal-token": token,
          "x-chassis-budget-ms": "15000",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body,
      ),
    async stop() {
      await stop(sample);
      await new Promise((r) => people.close(r));
      await permissionsSwitch.close();
      await permissionsCalls.close();
      await openfga.close();
      await stop(permissions);
      await stop(edge);
      await keycloak.close();
    },
  };
}

/** The example routes of sample, made through either target's `call`. */
function exampleCalls(call: Stack["call"]): Pick<Stack, "create" | "read" | "share" | "unshare"> {
  return {
    create: (who, name = `authz-${RUN}-${randomUUID()}`) =>
      call(who, "POST", "/v1/examples", "/v1/examples", { body: { name }, headers: { "idempotency-key": randomUUID() } }),
    read: (who, id) => call(who, "GET", "/v1/examples/{id}", `/v1/examples/${id}`),
    share: (who, id, user, version) =>
      call(who, "POST", "/v1/examples/{id}/viewers", `/v1/examples/${id}/viewers`, {
        body: { user: user.sub },
        headers: { "idempotency-key": randomUUID(), "if-match": `"${version}"` },
      }),
    unshare: (who, id, user, version, key = randomUUID()) =>
      call(who, "DELETE", "/v1/examples/{id}/viewers/{user}", `/v1/examples/${id}/viewers/${user.sub}`, {
        headers: { "idempotency-key": key, "if-match": `"${version}"` },
      }),
  };
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

/** A service-context token as edge-auth mints it, signed with edge-auth's key (test only; never printed, T-05-77). */
function signServiceToken(key: KeyObject, kid: string, { sub, aud, tenant }: ServiceTokenInput): string {
  const iat = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "EdDSA", typ: "at+jwt", kid }));
  const claims = { iss: EDGE_ISSUER, aud, sub, client_id: sub, tenant, scope: "", jti: randomUUID(), iat, exp: iat + 60 };
  const input = `${header}.${b64url(JSON.stringify(claims))}`;
  return `${input}.${b64url(sign(null, Buffer.from(input), key))}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// The host target (plan 05-30; CONTEXT D-04). The stack is the one scripts/up started on harry-msi-server: nothing is
// started or stopped here except permissions, for the tests that need it unreachable. Tokens and passwords are read from
// files and never written to a log or an assertion message (T-05-79).

interface HostUser {
  username: string;
  sub: string;
  tenantId: string;
  token: string;
  exp: number;
  /** Only in a session that used two-step sign-in, which a refresh keeps (see useTwoSteps). */
  refresh?: string;
}

let hostUsers: HostUser[] = [];
const hostTurns = new Map<string, number>();

/**
 * The host has fixed test users, not a fresh person per call. Every test takes its first person and then its second, so
 * `person(tenant)` hands out the tenant's users in turn (anne is the first, bob the second), starting again at each
 * startStack. A test that needs another tenant cannot run on a one-tenant deployment; it is in HOST_SKIPS.
 */
function hostPerson(tenant: Person["tenant"]): Person {
  const users = hostUsers.filter((u) => u.tenantId === tenant.id);
  if (users.length < 2) throw new Error(`the host has ${users.length} test user(s) of tenant ${tenant.alias}; two are needed (AUTHZ_HOST_USERS)`);
  const turn = hostTurns.get(tenant.id) ?? 0;
  hostTurns.set(tenant.id, turn + 1);
  return { sub: (users[turn % users.length] as HostUser).sub, tenant };
}

/** One HTTPS request to Kong, verifying its certificate (never insecure); the body is parsed as JSON when it is JSON. */
export function hostHttps(method: string, path: string, headers: Record<string, string>, body?: string, timeoutMs = 30_000): Promise<Reply> {
  const url = new URL(path, HOST.baseUrl());
  const ca = readFileSync(HOST.cacert());
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      { method, ca, headers: { ...headers, ...(body === undefined ? {} : { "content-length": String(Buffer.byteLength(body)) }) } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers)) for (const x of [v].flat()) if (x !== undefined) h.append(k, x);
          resolve({ status: res.statusCode ?? 0, headers: h, body: parseBody(Buffer.concat(chunks).toString("utf8")), ms: performance.now() - started });
        });
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`${method} ${url.pathname} timed out`)));
    req.on("error", reject);
    req.end(body);
  });
}

/** A test user's access token through Kong's public token route, as scripts/edge-check fetches it (so `iss` is the public URL). */
export async function hostLogin(username: string): Promise<HostUser> {
  return hostTokens(username, { grant_type: "password", username, password: hostPassword(), scope: "openid organization" });
}

const hostPassword = () => readFileSync(HOST.passwordFile(), "utf8").replace(/\r?\n$/, "");
const FORM = { "content-type": "application/x-www-form-urlencoded" };

async function hostTokens(username: string, grant: Record<string, string>): Promise<HostUser> {
  const form = new URLSearchParams({ client_id: "setpiece-test", ...grant });
  const r = await hostHttps("POST", "/realms/setpiece/protocol/openid-connect/token", FORM, form.toString());
  // The status only: a token response can echo the request.
  if (r.status !== 200) throw new Error(`the token request for ${username} answered ${r.status}`);
  const { access_token: token, refresh_token: refresh } = r.body as { access_token: string; refresh_token: string };
  const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as {
    sub: string;
    exp: number;
    organization?: Record<string, { tenant_id?: string[] }>;
  };
  const ids = Object.values(claims.organization ?? {}).flatMap((o) => o.tenant_id ?? []);
  if (ids.length !== 1) throw new Error(`${username}'s token names ${ids.length} tenant ids; one is needed`);
  return { username, sub: claims.sub, tenantId: ids[0] as string, token, exp: claims.exp, ...(grant["grant_type"] === "password" ? {} : { refresh }) };
}

/**
 * From here on `who` calls in a session that used two-step sign-in, as an admin must (plan 3.6). On the host a password grant
 * can't make one, so this signs in as a browser would and sets up an app, then removes the app: the session stays, and the
 * password alone still signs them in elsewhere. In CI everyone's token already says so.
 */
export async function useTwoSteps(who: Person): Promise<void> {
  if (!ON_HOST) return;
  const i = hostUsers.findIndex((u) => u.sub === who.sub);
  const { username } = hostUsers[i] as HostUser;
  const back = new URL("/two-step", HOST.baseUrl()).href;
  const cookies = new Map<string, string>();
  const go = async (path: string, form?: Record<string, string>): Promise<{ html: string; url: URL }> => {
    const cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const r = await hostHttps(form ? "POST" : "GET", path, { cookie, ...(form && FORM) }, form && new URLSearchParams(form).toString());
    for (const [, k, v] of r.headers.getSetCookie().map((c) => /^([^=]+)=([^;]*)/.exec(c)!)) cookies.set(k!, v!);
    const to = r.headers.get("location");
    const url = new URL(to ?? path, HOST.baseUrl());
    return to === null || url.href.startsWith(back) ? { html: String(r.body), url } : go(url.href);
  };
  const action = (html: string) => /<form[^>]*action="([^"]+)"/.exec(html)?.[1]?.replaceAll("&amp;", "&") ?? "";

  const verifier = randomUUID() + randomUUID();
  const ask = {
    client_id: "setpiece-test", response_type: "code", scope: "openid organization", redirect_uri: back, acr_values: "2",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  };
  let at = await go(`/realms/setpiece/protocol/openid-connect/auth?${new URLSearchParams(ask).toString()}`);
  for (let n = 0; n < 2 && at.html.includes('id="kc-form-login"'); n++) at = await go(action(at.html), { username, password: hostPassword(), credentialId: "" });
  const key = /name="totpSecret" value="([^"]+)"/.exec(at.html)?.[1];
  if (key === undefined) throw new Error(`${username} was not shown how to set up two-step sign-in`);
  at = await go(action(at.html), { totp: codeFor(key), totpSecret: key, userLabel: "" });
  const code = at.url.searchParams.get("code");
  if (code === null) throw new Error(`${username}'s two-step sign-in did not finish`);
  hostUsers[i] = await hostTokens(username, { grant_type: "authorization_code", code, redirect_uri: back, code_verifier: verifier });

  kcadm(`app=$($k get users/${who.sub}/credentials -r setpiece --fields type,id --format csv --noquotes | sed -n 's/^otp,//p')
$k delete "users/${who.sub}/credentials/$app" -r setpiece`);
}

/** What an authenticator app shows for `key` now (RFC 6238). */
function codeFor(key: string): string {
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac("sha1", key).update(count).digest();
  return String((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** On the host: runs `script` in the keycloak container, where `$k` is kcadm.sh signed in as Keycloak's admin. */
export function kcadm(script: string): void {
  const password = readFileSync(`${ROOT}secrets/keycloak_admin_password`, "utf8");
  const r = compose(["exec", "-T", "keycloak", "bash", "-s"], `set -e
k=/opt/keycloak/bin/kcadm.sh
$k config credentials --server http://localhost:8080 --realm master --user admin --password '${password}'
${script}
`);
  if (r.status !== 0) throw new Error(`kcadm failed (${r.status}): ${r.stderr.slice(-300)}`);
}

/** A fetch made from inside the sample container (services network), for the routes that are not behind Kong. The request goes in on stdin. */
const INSIDE_FETCH = [
  'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",async()=>{const r=JSON.parse(s);const t=performance.now();',
  "const res=await fetch(r.url,{method:r.method,headers:r.headers,body:r.body});const text=await res.text();",
  "process.stdout.write(JSON.stringify({status:res.status,headers:[...res.headers],text,ms:performance.now()-t}))})",
].join("");

export function insideSample(url: string, method: string, headers: Record<string, string>, body?: unknown): Reply {
  const req = { url, method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const r = compose(["exec", "-T", "sample", "/nodejs/bin/node", "-e", INSIDE_FETCH], JSON.stringify(req));
  if (r.status !== 0) throw new Error(`the request from inside the sample container failed (${r.status}): ${r.stderr.slice(-300)}`);
  const out = JSON.parse(r.stdout) as { status: number; headers: [string, string][]; text: string; ms: number };
  return { status: out.status, headers: new Headers(out.headers), body: parseBody(out.text), ms: out.ms };
}

function mustCompose(args: string[]): void {
  const r = compose(args);
  if (r.status !== 0) throw new Error(`compose ${args.join(" ")} failed (${r.status}): ${r.stderr.slice(-300)}`);
}

/** The running stack on the host, behind Kong. `output` of each service is its Compose log since this call. */
async function startHostStack(): Promise<Stack> {
  const since = new Date().toISOString();
  const users = HOST.users();
  hostUsers = await Promise.all(users.map(hostLogin));
  hostTurns.clear();

  const logs = (name: string): Proc => ({
    name,
    port: 0,
    get output() {
      const r = compose(["logs", "--no-log-prefix", "--since", since, name]);
      return [r.stdout, r.stderr];
    },
  });
  const tokenFor = async (who: Person): Promise<string> => {
    const i = hostUsers.findIndex((u) => u.sub === who.sub);
    const user = hostUsers[i];
    if (user === undefined) throw new Error("not a host test user");
    // The test client's tokens live 30 s: fetch a new one 5 s before the old one runs out.
    if (user.exp * 1000 - Date.now() > 5_000) return user.token;
    hostUsers[i] = await (user.refresh === undefined ? hostLogin(user.username) : hostTokens(user.username, { grant_type: "refresh_token", refresh_token: user.refresh }));
    return (hostUsers[i] as HostUser).token;
  };
  const call: Stack["call"] = async (who, method, _route, path, init = {}) =>
    hostHttps(
      method,
      path,
      {
        authorization: `Bearer ${await tokenFor(who)}`,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
        ...init.headers,
      },
      init.body === undefined ? undefined : JSON.stringify(init.body),
    );

  // "Refuse every connection to permissions" on the host: permissions is stopped, and started again (healthy) by pass().
  const permissionsSwitch: Switch = {
    port: 0,
    connections: 0,
    refuse: () => mustCompose(["stop", "permissions"]),
    pass: () => mustCompose(["up", "-d", "--no-deps", "--no-recreate", "--wait", "permissions"]),
    close: async () => {},
  };
  const unrecorded = (): Recorder => ({ port: 0, requests: [], close: async () => {} });

  const serviceToken: Stack["serviceToken"] = async (input) => {
    const key = createPrivateKey(readFileSync(HOST.signingKeyFile(), "utf8"));
    const { x } = createPublicKey(key).export({ format: "jwk" });
    // edge-auth's kid is the RFC 7638 thumbprint of the public key (services/edge-auth/src/keys.ts).
    const kid = createHash("sha256").update(JSON.stringify({ crv: "Ed25519", kty: "OKP", x })).digest("base64url");
    return signServiceToken(key, kid, input);
  };

  return {
    observesCalls: false,
    edge: logs("edge-auth"),
    permissions: logs("permissions"),
    sample: logs("sample"),
    permissionsSwitch,
    permissionsCalls: unrecorded(),
    openfga: unrecorded(),
    call,
    ...exampleCalls(call),
    version: (id) => Number(psql("sample", `select version from examples where id = '${id}'`)),
    serviceToken,
    callPermissions: async (token, method, path, body) =>
      insideSample(
        `${HOST.permissionsUrl()}${path}`,
        method,
        { "x-chassis-internal-token": token, "x-chassis-budget-ms": "15000", ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body,
      ),
    async stop() {
      hostUsers = [];
    },
  };
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** One HTTP request; the reply's body is parsed as JSON when it is JSON, and `ms` is the time to the full answer. */
async function send(url: string, method: string, headers: Record<string, string>, body?: unknown): Promise<Reply> {
  const started = performance.now();
  const res = await fetch(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  const ms = performance.now() - started;
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, headers: res.headers, body: parsed, ms };
}

/** On a failed file, the processes' output is the only log there is: print it. */
export function dump(stack: Stack | undefined): void {
  if (!stack) return;
  for (const p of [stack.edge, stack.permissions, stack.sample]) {
    process.stdout.write(`----- ${p.name} -----\n${p.output.join("").split("\n").slice(-200).join("\n")}\n`);
  }
}

/** Polls `probe` until it returns true or `ms` pass. */
export async function within(ms: number, probe: () => Promise<boolean>): Promise<boolean> {
  const deadline = Date.now() + ms;
  for (;;) {
    if (await probe()) return true;
    if (Date.now() > deadline) return false;
    await sleep(500);
  }
}
