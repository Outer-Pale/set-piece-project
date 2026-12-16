import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { http, PROBLEM_TYPE_BASE } from "@outer-pale/chassis-http";
import { conformance, startTestJwks, TEST_ISSUER } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { routes } from "../src/routes/index.ts";

const build = (jwksUrl: string) =>
  http({
    routes,
    logger: createChassisLogger({ service: "edge-auth", write: () => undefined }),
    auth: { audience: "edge-auth", issuer: TEST_ISSUER, jwksUrl },
    lifecycle: createLifecycle(),
  });

conformance(
  { name: "edge-auth", build: (jwks) => build(jwks.url) },
  // edge-auth has no token-bearing route: all three of its routes are `none-internal`, so the token checks
  // are skipped with the reason in the test name (REQ-5.12). The deadline check is skipped too, by design:
  // a budget is read only from a verified caller, and Kong sends edge-auth none.
  {
    routes: [
      { method: "POST", url: "/v1/authorize", auth: "none-internal" },
      { method: "GET", url: "/.well-known/jwks.json", auth: "none-internal" },
      { method: "POST", url: "/v1/service-tokens", auth: "none-internal" },
    ],
  },
);

// The one conformance check that applies to a route with no token (skeleton review M5): a refusal is a chassis Problem.
// A body that is not JSON reaches the error handler on every POST route, before any handler state is needed.
describe("conformance: edge-auth none-internal routes", () => {
  let app: Awaited<ReturnType<typeof build>>;
  let close: () => Promise<void>;
  beforeAll(async () => {
    const jwks = await startTestJwks();
    app = await build(jwks.url);
    close = async () => {
      await app.close();
      await jwks.close();
    };
  });
  afterAll(async () => close());

  it.each(["/v1/authorize", "/v1/service-tokens"])("problem: shape on POST %s", async (url) => {
    const res = await app.inject({ method: "POST", url, headers: { "content-type": "application/json" }, payload: "{" });
    expect(res.statusCode).toBe(400);
    expect(String(res.headers["content-type"])).toContain("application/problem+json");
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(Object.keys(body).sort().filter((k) => !["detail", "instance", "errors"].includes(k))).toEqual([
      "code",
      "retryable",
      "status",
      "title",
      "type",
    ]);
    expect(body).toMatchObject({ status: 400, retryable: false, type: `${PROBLEM_TYPE_BASE}${String(body["code"])}` });
    expect(body).not.toHaveProperty("tenant");
  });
});
