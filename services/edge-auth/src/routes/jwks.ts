import type { RouteDeclaration } from "@outer-pale/chassis-http";
import Type from "typebox";
import type { Runtime } from "./index.ts";

export const JWKS_PATH = "/.well-known/jwks.json";

/** `GET /.well-known/jwks.json`: the one Ed25519 key that verifies every internal token (REQ-5.10). */
export const jwksRoute = (runtime: Runtime): RouteDeclaration => ({
  method: "GET",
  path: JWKS_PATH,
  auth: "none-internal",
  callers: "service",
  idempotent: true,
  timeoutMs: 2000,
  schema: {
    response: {
      200: Type.Object({
        keys: Type.Array(
          Type.Object({
            kty: Type.String(),
            crv: Type.String(),
            x: Type.String(),
            kid: Type.String(),
            alg: Type.String(),
            use: Type.String(),
          }),
        ),
      }),
    },
  },
  handler: (_request, reply) => {
    void reply.header("cache-control", "max-age=60");
    return { keys: [runtime.publicJwk] };
  },
});
