import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { http } from "@outer-pale/chassis-http";
import { conformance, TEST_ISSUER } from "@outer-pale/chassis-testing";
import { routes } from "../src/routes/index.ts";

conformance(
  {
    name: "edge-auth",
    build: (jwks) =>
      http({
        routes,
        logger: createChassisLogger({ service: "edge-auth", write: () => undefined }),
        auth: { audience: "edge-auth", issuer: TEST_ISSUER, jwksUrl: jwks.url },
        lifecycle: createLifecycle(),
      }),
  },
  // edge-auth has no token-bearing route: both of its routes are `none-internal`, so the token checks
  // are skipped with the reason in the test name (REQ-5.12).
  {
    routes: [
      { method: "POST", url: "/v1/authorize", auth: "none-internal" },
      { method: "GET", url: "/.well-known/jwks.json", auth: "none-internal" },
    ],
  },
);
