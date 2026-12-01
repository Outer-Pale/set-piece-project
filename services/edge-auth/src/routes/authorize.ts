import { type RouteDeclaration, ProblemException } from "@outer-pale/chassis-http";
import { decodeJwt } from "jose";
import Type from "typebox";
import { authorize } from "../authorize.ts";
import type { Runtime } from "./index.ts";

/** The most a request body may be: Kong sends one short header value and three short strings. */
export const AUTHORIZE_BODY_LIMIT = 16384;

/**
 * `POST /v1/authorize`: a thin adapter over `authorize()`. On success it answers 200 with the three
 * headers Kong copies to the upstream request and an empty body; on refusal it throws the Problem
 * and the chassis error handler answers with its status (REQ-5.6).
 */
export const authorizeRoute = (runtime: Runtime): RouteDeclaration => ({
  method: "POST",
  path: "/v1/authorize",
  auth: "none-internal",
  callers: "service",
  idempotent: "none",
  timeoutMs: 2000,
  bodyLimit: AUTHORIZE_BODY_LIMIT,
  schema: {
    body: Type.Object(
      {
        authorization: Type.Optional(Type.String()),
        route: Type.String(),
        method: Type.String(),
        path: Type.String(),
      },
      { additionalProperties: false },
    ),
    response: { 200: Type.Null() },
  },
  handler: async (request, reply) => {
    const body = request.body as { authorization?: string; route: string; method: string; path: string };
    const result = await authorize(
      { authorization: body.authorization, route: body.route, method: body.method, path: body.path },
      runtime.deps,
    );
    if (!result.ok) throw new ProblemException(result.problem);

    // One line per token, with its claims and never the token itself (REQ-5.11, T-02-56).
    const claims = decodeJwt(result.internalToken);
    request.log.info(
      {
        event: "token.issued",
        tenant: claims["tenant"],
        jti: claims.jti,
        aud: claims.aud,
        sub: claims.sub,
        client_id: claims["client_id"],
        lifetime_s: (claims.exp ?? 0) - (claims.iat ?? 0),
      },
      "internal token issued",
    );

    return reply
      .header("x-chassis-internal-token", result.internalToken)
      .header("x-chassis-correlation-id", result.correlationId)
      .header("x-chassis-budget-ms", String(result.budgetMs))
      .code(200)
      .send();
  },
});
