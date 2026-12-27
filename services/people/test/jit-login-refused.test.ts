// JiT (plan 2.3): Keycloak refusing the service's own login (a wrong secret, or a token it never accepts) is a fault of the
// platform: a retryable 503, not a 401 or 403 that blames the caller, no endless retry, and nothing secret in the log.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mintInternalToken, startTestJwks } from "@outer-pale/chassis-testing";
import { expect, it } from "vitest";
import { buildApp } from "./fixtures/app.ts";
import { id, SECRET, TENANT_A } from "./fixtures/keycloak.ts";

it("jit-login-refused: a refused login is a retryable 503 on both routes, after a bounded number of calls", async () => {
  const jwks = await startTestJwks();
  try {
    for (const givesTokens of [false, true]) {
      let calls = 0;
      const server = createServer((req, res) => {
        calls += 1;
        req.resume();
        const token = givesTokens && (req.url ?? "").endsWith("/token");
        res.writeHead(token ? 200 : 401, { "content-type": "application/json" });
        res.end(JSON.stringify(token ? { access_token: "kc-token-value", expires_in: 300 } : { error: "unauthorized_client" }));
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const lines: string[] = [];
      const app = await buildApp(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, jwks.url, lines);
      try {
        for (const [url, sub] of [
          ["/v1/people", "11111111-1111-4111-8111-111111111111"],
          [`/v1/people/${id(1)}/active`, "svc:sample"],
        ] as const) {
          const client = sub.startsWith("svc:") ? sub : "setpiece-test";
          const token = await mintInternalToken({ aud: "people", sub, client_id: client, tenant: TENANT_A }, { jwks });
          const res = await app.inject({ method: "GET", url, headers: { "x-chassis-internal-token": token } });
          expect(JSON.parse(res.body)).toMatchObject({ status: 503, code: "unavailable", retryable: true });
          expect(res.statusCode).toBe(503);
        }
        expect(calls).toBeGreaterThan(0);
        expect(calls).toBeLessThanOrEqual(12);
        const log = lines.join("\n");
        for (const secret of [SECRET, "kc-token-value"]) expect(log).not.toContain(secret);
      } finally {
        await app.close();
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    }
  } finally {
    await jwks.close();
  }
});
