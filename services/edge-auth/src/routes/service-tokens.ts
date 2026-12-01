import { type RouteDeclaration, ProblemException } from "@outer-pale/chassis-http";
import Type from "typebox";
import { serviceToken } from "../service-token.ts";
import type { ServiceTokenDeps } from "../types.ts";

/**
 * `POST /v1/service-tokens`: a service asks for a 60 s token addressed to one audience (CONTEXT D-28).
 * It authenticates with HTTP Basic (service name and its own client secret), so it is `none-internal`
 * like `/v1/authorize`: it cannot carry an internal token.
 */
export const serviceTokensRoute = (serviceTokens: () => ServiceTokenDeps): RouteDeclaration => ({
  method: "POST",
  path: "/v1/service-tokens",
  auth: "none-internal",
  callers: "service",
  idempotent: "none",
  timeoutMs: 2000,
  bodyLimit: 1024,
  schema: {
    body: Type.Object({ audience: Type.String(), tenant: Type.String() }, { additionalProperties: false }),
    response: {
      200: Type.Object(
        { access_token: Type.String(), token_type: Type.Literal("Bearer"), expires_in: Type.Integer() },
        { additionalProperties: false },
      ),
    },
  },
  handler: async (request, reply) => {
    const body = request.body as { audience: string; tenant: string };
    const result = await serviceToken(
      { authorization: request.headers.authorization, audience: body.audience, tenant: body.tenant, remote: request.ip },
      serviceTokens(),
    );
    if (!result.ok) {
      if (result.retryAfterS !== undefined) void reply.header("retry-after", String(result.retryAfterS));
      throw new ProblemException(result.problem);
    }

    // One line per token: who, for whom, and its id. Never the token or the secret (T-05-53).
    request.log.info(
      { event: "token.issued", kind: "service", sub: result.claims.sub, tenant: body.tenant, aud: body.audience, jti: result.claims.jti },
      "service token issued",
    );
    void reply.header("cache-control", "no-store");
    return reply.code(200).send({ access_token: result.token, token_type: "Bearer", expires_in: result.expiresIn });
  },
});
