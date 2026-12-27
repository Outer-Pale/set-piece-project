import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { migrate } from "@outer-pale/chassis-db";
import { startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const A = "44444444-4444-4444-8444-444444444444";
const B = "77777777-7777-4777-8777-777777777777";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

/**
 * Loaded before src/main.ts: the two things a container gives it that a test cannot. Secrets are read from SECRETS_DIR
 * instead of /run/secrets/chassis, and port 8080 becomes a free port, written to stderr.
 */
const PRELOAD = `
import fs from "node:fs";
import net from "node:net";
import { syncBuiltinESMExports } from "node:module";
const root = "/run/secrets/chassis/";
const read = fs.readFileSync;
fs.readFileSync = (path, ...rest) =>
  read(typeof path === "string" && path.startsWith(root) ? process.env.SECRETS_DIR + "/" + path.slice(root.length) : path, ...rest);
syncBuiltinESMExports();
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (options, ...rest) {
  if (options === null || typeof options !== "object" || options.port !== 8080) return listen.call(this, options, ...rest);
  this.once("listening", () => process.stderr.write("LISTENING=" + this.address().port + "\\n"));
  return listen.call(this, { ...options, port: 0 }, ...rest);
};
`;

// Plan 2.5: "sample runs it in the background at each start-up, so a deploy needs no extra step". The real src/main.ts, as
// its container starts it, over a real Postgres; Kafka and OpenFGA are unreachable, which must not stop it (R-6).
describe("the back-fill at start-up", { timeout: 90_000 }, () => {
  let pg: TestPostgres;
  let stub: Server;
  let dir: string;
  let child: ChildProcess | undefined;
  /** Each direct grant the stub permissions received: the body, and the tenant of the service token it came with. */
  const grants: { object: string; relation: string; user: string; tokenTenant: string }[] = [];

  const q = (sql: string) => pg.admin(sql, "sample");

  async function until<T>(read: () => T | Promise<T>, ok: (v: T) => boolean, what: string, output: () => string): Promise<T> {
    const end = Date.now() + 40_000;
    for (;;) {
      const v = await read();
      if (ok(v)) return v;
      if (Date.now() > end || (child !== undefined && child.exitCode !== null)) throw new Error(`${what} did not happen (exit ${child?.exitCode})\n${output()}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  function startMain(index: string) {
    const url = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
    let output = "";
    const started = spawn(
      process.execPath,
      ["--import", pathToFileURL(join(dir, "preload.mjs")).href, "--import", "@outer-pale/chassis-core/register", "src/main.ts"],
      {
        cwd: serviceDir,
        env: {
          ...process.env,
          OTEL_SDK_DISABLED: "true",
          SECRETS_DIR: dir,
          PLATFORM__INDEX: index,
          DB__HOST: pg.host,
          DB__PORT: String(pg.port),
          AUTH__ISSUER: "http://edge-auth:8080",
          AUTH__JWKS_URL: `${url}/.well-known/jwks.json`,
          AUTHZ__URL: "http://127.0.0.1:1",
          AUTHZ__STORE_ID: "store-test",
          AUTHZ__MODEL_ID: "model-test",
          USES__PERMISSIONS__URL: url,
          USES__EDGE_AUTH__URL: url,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    started.stdout.on("data", (c: Buffer) => (output += c.toString("utf8")));
    started.stderr.on("data", (c: Buffer) => (output += c.toString("utf8")));
    child = started;
    return {
      output: () => output,
      ready: async () => {
        const port = await until(() => /LISTENING=(\d+)/.exec(output)?.[1], (p) => p !== undefined, "listening", () => output);
        await until(
          () => fetch(`http://127.0.0.1:${port}/readyz`).then((r) => r.status, () => 0),
          (status) => status === 200,
          "/readyz 200",
          () => output,
        );
      },
    };
  }

  beforeAll(async () => {
    pg = await startTestPostgres({ services: ["sample"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "sample", settings, password: pg.password, serviceDir });
    dir = mkdtempSync(join(tmpdir(), "sample-main-"));
    writeFileSync(join(dir, "preload.mjs"), PRELOAD);
    writeFileSync(join(dir, "db-password"), pg.password);
    for (const name of ["kafka-password", "openfga-key", "client-secret"]) writeFileSync(join(dir, name), `test-${name}`);
    writeFileSync(join(dir, "index.json"), JSON.stringify({ tenants: [A, B], senders: {}, ownedTypes: { sample: ["sample_example"] } }));
    // edge-auth and permissions in one: the token names its tenant, so a link sent with another organisation's token shows.
    stub = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, string>;
        if (req.url === "/v1/service-tokens") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ access_token: `token-for-${body["tenant"]}`, expires_in: 60 }));
          return;
        }
        if (req.url === "/v1/grants") {
          const tokenTenant = String(req.headers["x-chassis-internal-token"]).replace("token-for-", "");
          grants.push({ object: body["object"] ?? "", relation: body["relation"] ?? "", user: body["user"] ?? "", tokenTenant });
          res.writeHead(204).end();
          return;
        }
        res.writeHead(404).end();
      });
    });
    stub.listen(0, "127.0.0.1");
    await once(stub, "listening");
  }, 180_000);
  afterEach(async () => {
    const running = child;
    child = undefined;
    if (running === undefined || running.exitCode !== null || running.signalCode !== null) return;
    const exited = once(running, "exit");
    running.kill("SIGKILL");
    await exited;
  });
  afterAll(async () => {
    stub?.closeAllConnections();
    stub?.close();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    await pg?.stop();
  }, 60_000);

  it("jit-startup-links: starting the service links the old examples of every organisation in the platform index, each with its own organisation's token", async () => {
    await q(`insert into examples (tenant_id, name) values ('${A}', 'old-a'), ('${B}', 'old-b')`);
    const main = startMain(join(dir, "index.json"));
    await main.ready();
    await until(() => q("select count(*) from examples where not tenant_linked"), (n) => n === "0", "linking every example", main.output);
    await until(() => grants.length, (n) => n >= 2, "two direct grants", main.output);
    const id = (name: string) => q(`select id from examples where name = '${name}'`);
    expect(grants).toHaveLength(2);
    expect(grants).toEqual(
      expect.arrayContaining([
        { object: `sample_example:${await id("old-a")}`, relation: "tenant", user: `tenant:${A}`, tokenTenant: A },
        { object: `sample_example:${await id("old-b")}`, relation: "tenant", user: `tenant:${B}`, tokenTenant: B },
      ]),
    );
  });

  it("jit-startup-no-index: with no platform index the service still starts, becomes ready and stays up, as it did before the back-fill", async () => {
    const main = startMain(join(dir, "missing.json"));
    await main.ready();
    await new Promise((r) => setTimeout(r, 1_000));
    expect(child?.exitCode, main.output()).toBeNull();
    await main.ready();
  });
});
