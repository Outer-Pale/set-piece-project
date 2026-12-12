import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import {
  mintAccessToken,
  mintInternalToken,
  startTestJwks,
  startTestPostgres,
  type TestJwks,
  type TestPostgres,
} from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Two real processes, no Kong: edge-auth mints, sample verifies with keys it fetches from edge-auth's JWKS URL.
// Neither service's source is imported (ADR 0002): each is started from its own entry file.
// sample needs its database (Phase 3): a postgres:18 Testcontainer, migrated by `chassis migrate` in sample's folder.
// Both read the password from /run/secrets/chassis/db-password, which the CI step writes (test-password).
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const ROOT = here("../../");
const WORK = `${ROOT}.work/e2e/`;
const LISTEN_PORT = here("./fixtures/listen-port.mjs");

const KEYCLOAK_ISSUER = "http://localhost:8080/realms/setpiece";
const EDGE_ISSUER = "http://edge-auth:8080";
const DEV_TENANT_ID = "6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90";
const SUB = "5c0e3d1a-0d38-4d2f-9f43-8d6f6a1f2b11";

interface Proc {
  child: ChildProcess;
  port: number;
  output: string[];
}

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

async function startService(dir: string, args: string[], env: Record<string, string>): Promise<Proc> {
  const port = await freePort();
  const output: string[] = [];
  const child = spawn(
    process.execPath,
    ["--import", LISTEN_PORT, "--import", "@outer-pale/chassis-core/register", "src/main.ts", ...args],
    { cwd: `${ROOT}services/${dir}`, env: { ...process.env, ...env, E2E_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] },
  );
  child.stdout?.on("data", (d: Buffer) => output.push(d.toString()));
  child.stderr?.on("data", (d: Buffer) => output.push(d.toString()));
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`${dir} exited ${child.exitCode}:\n${output.join("")}`);
    try {
      if ((await fetch(`http://127.0.0.1:${port}/readyz`)).status === 200) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`${dir} not ready in 30 s:\n${output.join("")}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  return { child, port, output };
}

async function stop(p: Proc | undefined): Promise<void> {
  if (!p || p.child.exitCode !== null) return;
  const done = new Promise((r) => p.child.once("exit", r));
  p.child.kill("SIGKILL");
  await done;
}

describe("edge-auth to sample, two processes", () => {
  let keycloak: TestJwks;
  let pg: TestPostgres;
  let edge: Proc;
  let sample: Proc;
  let sampleOtherIssuer: Proc;
  let recorder: Server;
  let recorderPaths: string[] = [];

  // A pass-through in front of edge-auth that records which paths sample asked for.
  async function startRecorder(upstreamPort: number): Promise<number> {
    recorder = createServer((req, res) => {
      recorderPaths.push(req.url ?? "");
      void fetch(`http://127.0.0.1:${upstreamPort}${req.url}`).then(async (up) => {
        res.writeHead(up.status, Object.fromEntries(up.headers));
        res.end(Buffer.from(await up.arrayBuffer()));
      });
    });
    await new Promise<void>((r) => recorder.listen(0, "127.0.0.1", r));
    return (recorder.address() as AddressInfo).port;
  }

  beforeAll(async () => {
    mkdirSync(WORK, { recursive: true });
    const keyPath = `${WORK}edge_auth_signing_key`;
    writeFileSync(keyPath, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) as string);
    keycloak = await startTestJwks({ alg: "RS256" });
    pg = await startTestPostgres({ services: ["sample"] });
    // Phase 5: sample needs its OpenFGA store and model ids to start. No OpenFGA runs here, and none is needed:
    // OpenFGA is never a start-up or readiness dependency (R-6), and reading a missing example makes no check.
    const dbEnv = { DB__HOST: pg.host, DB__PORT: String(pg.port), AUTHZ__STORE_ID: "e2e-store", AUTHZ__MODEL_ID: "e2e-model" };
    const migrated = spawnSync("pnpm", ["exec", "chassis", "migrate"], {
      cwd: `${ROOT}services/sample`,
      env: { ...process.env, ...dbEnv },
      encoding: "utf8",
    });
    if (migrated.status !== 0) throw new Error(`chassis migrate failed:\n${migrated.stdout}${migrated.stderr}`);

    edge = await startService("edge-auth", ["--signing-key-path", keyPath], {
      KEYCLOAK_JWKS_URL: keycloak.url,
      KEYCLOAK_ISSUER,
      EDGE_AUTH_ISSUER: EDGE_ISSUER,
      TENANTS_FILE: here("./fixtures/tenants.yaml"),
      CLIENTS_FILE: here("./fixtures/clients.json"),
    });
    const recorderPort = await startRecorder(edge.port);
    const jwksUrl = `http://127.0.0.1:${recorderPort}/.well-known/jwks.json`;
    // The issuer is the configured name, not the address (D-06).
    sample = await startService("sample", [], { ...dbEnv, AUTH__JWKS_URL: jwksUrl, AUTH__ISSUER: EDGE_ISSUER });
    sampleOtherIssuer = await startService("sample", [], { ...dbEnv, AUTH__JWKS_URL: jwksUrl, AUTH__ISSUER: "http://elsewhere:8080" });
  }, 240_000);

  afterAll(async () => {
    await Promise.all([stop(sample), stop(sampleOtherIssuer), stop(edge)]);
    recorder?.close();
    await keycloak?.close();
    await pg?.stop();
  }, 60_000);

  const personToken = () =>
    mintAccessToken({
      jwks: keycloak,
      iss: KEYCLOAK_ISSUER,
      aud: ["setpiece-edge", "account"],
      claims: {
        sub: SUB,
        client_id: "setpiece-test",
        azp: "setpiece-test",
        scope: "openid organization",
        organization: { dev: { tenant_id: [DEV_TENANT_ID] } },
      },
    });

  async function authorize(route: string, path: string): Promise<Headers> {
    const res = await fetch(`http://127.0.0.1:${edge.port}/v1/authorize`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ authorization: `Bearer ${await personToken()}`, route, method: "GET", path }),
    });
    expect(res.status).toBe(200);
    return res.headers;
  }

  const callSample = (proc: Proc, token: string, budget = "15000") =>
    fetch(`http://127.0.0.1:${proc.port}/v1/examples`, {
      headers: { "x-chassis-internal-token": token, "x-chassis-budget-ms": budget },
    });

  it("a token minted by edge-auth reaches sample, which fetched its keys from edge-auth", async () => {
    recorderPaths = [];
    // An example that does not exist: the token was accepted and the tenant-scoped read ran, which answers 404 before any
    // permission check (skeleton review M17), so no OpenFGA is needed. The list asks OpenFGA first, and none runs here.
    const id = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";
    const h = await authorize("GET /v1/examples/{id}", `/v1/examples/${id}`);
    const res = await fetch(`http://127.0.0.1:${sample.port}/v1/examples/${id}`, {
      headers: { "x-chassis-internal-token": h.get("x-chassis-internal-token") as string, "x-chassis-budget-ms": h.get("x-chassis-budget-ms") as string },
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("not-found");
    expect(recorderPaths).toContain("/.well-known/jwks.json");
  });

  it("a token signed by a different key is refused with 401", async () => {
    const other = await startTestJwks();
    try {
      const token = await mintInternalToken(
        { aud: "sample", iss: EDGE_ISSUER, tenant: DEV_TENANT_ID, sub: SUB, client_id: "setpiece-test" },
        { jwks: other },
      );
      expect((await callSample(sample, token)).status).toBe(401);
    } finally {
      await other.close();
    }
  });

  it("a token edge-auth issued for another service is refused with 401 (wrong aud)", async () => {
    const h = await authorize("GET /v1/others/{id}", "/v1/others/1");
    const res = await callSample(sample, h.get("x-chassis-internal-token") as string);
    expect(res.status).toBe(401);
  });

  it("a sample configured for another issuer refuses edge-auth's token with 401", async () => {
    const h = await authorize("GET /v1/examples", "/v1/examples");
    const res = await callSample(sampleOtherIssuer, h.get("x-chassis-internal-token") as string);
    expect(res.status).toBe(401);
  });
});
