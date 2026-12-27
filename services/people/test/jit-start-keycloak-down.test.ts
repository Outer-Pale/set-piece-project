// JiT (plan 2.3): the real entry point, src/main.ts, starts and is ready with Keycloak down, answers 503, and gives people
// again once Keycloak is back, with no restart. A preload stands in for what a container gives: the secret file, and port
// 8080, which may be taken here.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mintInternalToken, startTestJwks, TEST_ISSUER } from "@outer-pale/chassis-testing";
import { expect, it } from "vitest";
import { id, SECRET, TENANT_A } from "./fixtures/keycloak.ts";

const PRELOAD = `
import fs from "node:fs";
import net from "node:net";
import { syncBuiltinESMExports } from "node:module";
const read = fs.readFileSync;
fs.readFileSync = (path, ...rest) => (String(path) === "/run/secrets/chassis/keycloak_people_secret" ? ${JSON.stringify(SECRET)} : read(path, ...rest));
syncBuiltinESMExports();
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (options, ...rest) {
  if (options?.port !== 8080) return listen.call(this, options, ...rest);
  this.once("listening", () => fs.writeSync(1, "TEST_PORT=" + this.address().port + "\\n"));
  return listen.call(this, { ...options, port: 0, host: "127.0.0.1" }, ...rest);
};
`;

const listenOn = async (server: Server, port: number): Promise<number> => {
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
};
const stop = async (server: Server): Promise<void> => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
};

it("jit-start-keycloak-down: main.ts is ready with Keycloak down, answers 503, and recovers without a restart", { timeout: 40_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "jit-people-"));
  const jwks = await startTestJwks();
  const keycloak = createServer((req, res) => {
    req.resume();
    const url = req.url ?? "";
    const body = url.endsWith("/token")
      ? { access_token: "t", expires_in: 300 }
      : url.includes("/members")
        ? [{ id: id(1), username: "alice", enabled: true, firstName: "Alice", lastName: "Example" }]
        : [{ id: "org" }];
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  const probe = createServer();
  const keycloakPort = await listenOn(probe, 0);
  await stop(probe);

  let child: ChildProcess | undefined;
  let output = "";
  try {
    const preload = join(dir, "preload.mjs");
    writeFileSync(preload, PRELOAD);
    child = spawn(process.execPath, ["--import", pathToFileURL(preload).href, "--import", "@outer-pale/chassis-core/register", "src/main.ts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: {
        PATH: process.env["PATH"],
        HOME: dir,
        OTEL_SDK_DISABLED: "true",
        KEYCLOAK_URL: `http://127.0.0.1:${keycloakPort}`,
        AUTH__ISSUER: TEST_ISSUER,
        AUTH__JWKS_URL: jwks.url,
      },
    });
    child.stdout?.on("data", (chunk) => (output += String(chunk)));
    child.stderr?.on("data", (chunk) => (output += String(chunk)));
    await expect.poll(() => output, { timeout: 20_000 }).toMatch(/TEST_PORT=\d+\n/);
    const base = `http://127.0.0.1:${/TEST_PORT=(\d+)/.exec(output)?.[1]}`;
    const people = async () => {
      const token = await mintInternalToken({ aud: "people", client_id: "setpiece-test", tenant: TENANT_A }, { jwks });
      const res = await fetch(`${base}/v1/people`, { headers: { "x-chassis-internal-token": token } });
      return { status: res.status, body: (await res.json()) as unknown };
    };

    await expect.poll(async () => (await fetch(`${base}/readyz`)).status, { timeout: 5_000 }).toBe(200);
    expect(await people()).toMatchObject({ status: 503, body: { code: "unavailable", retryable: true } });
    expect((await fetch(`${base}/readyz`)).status).toBe(200);

    await listenOn(keycloak, keycloakPort);
    expect(await people()).toEqual({ status: 200, body: { items: [{ id: id(1), name: "Alice Example" }] } });
    expect(child.exitCode).toBeNull();
    expect(output).not.toContain(SECRET);
  } finally {
    child?.kill("SIGKILL");
    if (keycloak.listening) await stop(keycloak);
    await jwks.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
