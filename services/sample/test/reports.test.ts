import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, startTestJwks, TEST_ISSUER, type TestJwks } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { routes } from "../src/routes/index.ts";
import { fixtureRoutes } from "./fixtures/routes.ts";

const TENANT = "22222222-2222-4222-8222-222222222222";

describe("exception reports (REQ-4.15)", () => {
  let jwks: TestJwks;
  let app: Awaited<ReturnType<typeof http>>;
  const lines: Record<string, unknown>[] = [];
  const reports = () => lines.filter((l) => l["event"] === "chassis.http.unhandled_error");

  beforeAll(async () => {
    jwks = await startTestJwks();
    app = await http({
      routes: [...routes, ...fixtureRoutes],
      logger: createChassisLogger({ service: "sample", write: (l) => lines.push(JSON.parse(l) as Record<string, unknown>) }),
      auth: { audience: "sample", issuer: TEST_ISSUER, jwksUrl: jwks.url },
      lifecycle: createLifecycle(),
    });
  });
  afterAll(async () => {
    await app.close();
    await jwks.close();
  });

  async function get(url: string) {
    const token = await mintInternalToken({ aud: "sample", tenant: TENANT }, { jwks });
    return app.inject({ method: "GET", url, headers: { "x-chassis-internal-token": token } });
  }

  it("a thrown error gives a 500 Problem without detail and exactly one report", async () => {
    lines.length = 0;
    const res = await get("/v1/fixtures/throw");
    expect(res.statusCode).toBe(500);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.body).not.toContain("fixture secret detail");
    expect(res.json()).not.toHaveProperty("detail");
    expect(reports()).toHaveLength(1);
  });

  it("a 403 gives no report", async () => {
    lines.length = 0;
    const res = await get("/v1/fixtures/forbidden");
    expect(res.statusCode).toBe(403);
    expect(reports()).toHaveLength(0);
  });

  it("a 422 gives no report", async () => {
    lines.length = 0;
    const res = await get("/v1/fixtures/unprocessable");
    expect(res.statusCode).toBe(422);
    expect(reports()).toHaveLength(0);
  });
});
