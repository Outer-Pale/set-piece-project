import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { createServer as createTcpServer, connect, type Server as TcpServer, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { mintAccessToken, startTestJwks, type TestJwks } from "@outer-pale/chassis-testing";

// The CI authz job's harness (plan 05-28; CONTEXT D-04; RESEARCH Pattern 8). The infrastructure is the test-only stand-in
// platform/chain/ci/compose.chain.yaml (Postgres, Kafka, Connect with sample's and permissions' connectors, OpenFGA with
// the store fga-init made from the real fga/fga.mod). edge-auth, permissions and sample run as Node processes on the
// runner, started from their own entry files (ADR 0002), with no Kong: a person's token goes through edge-auth's
// /v1/authorize as Kong's pre-function would send it (the 02-30 pattern). Failures are injected here, never in product code:
// sample reaches permissions through a TCP proxy the tests can make refuse, and OpenFGA through a recorder.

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
export const person = (tenant: Person["tenant"]): Person => ({ sub: randomUUID(), tenant });

export function compose(args: string[], input?: string): { stdout: string; stderr: string; status: number | null } {
  const r = spawnSync(`${CI}compose`, args, { input, encoding: "utf8", timeout: 300_000, maxBuffer: 64 * 1024 * 1024 });
  return { stdout: r.stdout ?? "", stderr: r.stderr ?? "", status: r.status };
}

/** Runs SQL as the superuser in the stand-in's Postgres (the local socket); one value per line, no headers. */
export function psql(db: string, sql: string): string {
  const r = compose(["exec", "-T", "postgres", "psql", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", db], sql);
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
  child: ChildProcess;
  port: number;
  output: string[];
}

/** How many lines of a process's output contain `text`. */
export const countLog = (p: Proc, text: string) => p.output.join("").split("\n").filter((l) => l.includes(text)).length;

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
  if (!p || p.child.exitCode !== null || p.child.signalCode !== null) return;
  const done = new Promise((r) => p.child.once("exit", r));
  p.child.kill("SIGTERM");
  const timer = setTimeout(() => p.child.kill("SIGKILL"), 25_000);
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
 * Vitest global setup: run once before every authz file. Migrates sample and permissions with their own `chassis migrate`,
 * then puts both generated connectors through connector-up.sh. permissions-connector runs with its dependencies, so Compose
 * waits for Connect to be healthy; sample-connector then runs with --no-deps, because its stand-in dependency
 * `sample-migrate` applies the event tables by hand and would now find them made by the real migration.
 */
export function setup(): void {
  mkdirSync(WORK, { recursive: true });
  migrate("sample");
  migrate("permissions");
  for (const args of [["permissions-connector"], ["--no-deps", "sample-connector"]]) {
    const r = compose(["--profile", "authz", "run", "--rm", "-T", ...args]);
    process.stdout.write(r.stdout);
    if (r.status !== 0) throw new Error(`${args.join(" ")} failed (${r.status}):\n${r.stderr}`);
  }
}

/** A TCP proxy in front of permissions: `refuse()` resets every open and new connection, `pass()` forwards again. */
export interface Switch {
  port: number;
  refuse(): void;
  pass(): void;
  close(): Promise<void>;
}

async function startSwitch(upstreamPort: number): Promise<Switch> {
  let refusing = false;
  const open = new Set<Socket>();
  const server: TcpServer = createTcpServer((client) => {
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

/** An HTTP pass-through in front of OpenFGA that keeps every request's path and body, so a test can count checks. */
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
}

export interface Stack {
  edge: Proc;
  permissions: Proc;
  sample: Proc;
  /** Between sample and permissions (`uses.permissions.url`). */
  permissionsSwitch: Switch;
  /** Between sample and OpenFGA (`authz.url`). */
  openfga: Recorder;
  /** A person's request to sample, through edge-auth's /v1/authorize as Kong would send it. */
  call(who: Person, method: string, route: string, path: string, init?: { body?: unknown; headers?: Record<string, string> }): Promise<Reply>;
  /** Creates an example as `who` (201 expected by the caller); returns the response. */
  create(who: Person, name?: string): Promise<Reply>;
  read(who: Person, id: string): Promise<Reply>;
  stop(): Promise<void>;
}

/** Starts edge-auth, permissions and sample against the stand-in. Each authz test file starts its own and stops it after. */
export async function startStack(): Promise<Stack> {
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
  writeFileSync(keyPath, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) as string);
  const edgeSecrets = secretsDir("edge-auth", { "clients/sample": "client-sample" });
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
  const permissionsSwitch = await startSwitch(permissions.port);
  const openfga = await startRecorder(OPENFGA_URL);
  const sample = await startService(
    "sample",
    [],
    {
      ...common,
      AUTHZ__URL: `http://127.0.0.1:${openfga.port}`,
      USES__PERMISSIONS__URL: `http://127.0.0.1:${permissionsSwitch.port}`,
      USES__EDGE_AUTH__URL: `http://127.0.0.1:${edge.port}`,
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
      },
    });

  const call: Stack["call"] = async (who, method, route, path, init = {}) => {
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
    const res = await fetch(`http://127.0.0.1:${sample.port}${path}`, {
      method,
      headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { status: res.status, headers: res.headers, body };
  };

  return {
    edge,
    permissions,
    sample,
    permissionsSwitch,
    openfga,
    call,
    create: (who, name = `authz-${randomUUID()}`) =>
      call(who, "POST", "/v1/examples", "/v1/examples", { body: { name }, headers: { "idempotency-key": randomUUID() } }),
    read: (who, id) => call(who, "GET", "/v1/examples/{id}", `/v1/examples/${id}`),
    async stop() {
      await stop(sample);
      await permissionsSwitch.close();
      await openfga.close();
      await stop(permissions);
      await stop(edge);
      await keycloak.close();
    },
  };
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
