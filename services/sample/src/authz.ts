import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { authz, OPENFGA_KEY_SECRET, type Authz, type AuthzSettingsType } from "@outer-pale/chassis-authz";
import { createOutbound, OutboundDeadline, serviceTokens, type ChassisLogger, type Outbound, type OutboundResponse, type OutboundSettingsType, type ServiceTokens } from "@outer-pale/chassis-core";
import { CHASSIS_DEADLINE, INTERNAL_TOKEN_HEADER, problem, ProblemException, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type, { type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

/** The OpenFGA type of the example aggregate: the service's name in underscore form, then the aggregate (D-20). */
export const EXAMPLE_TYPE = "sample_example";

/** The base module's organisation type. This service asks about it and never grants on it: `people` owns it. */
const ORGANISATION_TYPE = "tenant";

/** The service's model module, relative to the service directory. The image carries it: `authz()` reads it at start-up. */
export const MODEL = "src/authz/model.fga";

/** Where the platform mounts this service's client secret, the one it gets service tokens from edge-auth with (D-28). */
export const CLIENT_SECRET = "client-secret";

const serviceDir = fileURLToPath(new URL("..", import.meta.url));

/**
 * Every relation the model module defines, with its sensitivity (D-10): a check on a sensitive relation reads at higher
 * consistency. Start-up stops when this list and src/authz/model.fga differ.
 */
export const relations = [
  { type: EXAMPLE_TYPE, relation: "tenant", sensitive: false },
  { type: EXAMPLE_TYPE, relation: "owner", sensitive: false },
  { type: EXAMPLE_TYPE, relation: "viewer", sensitive: false },
  { type: EXAMPLE_TYPE, relation: "can_read", sensitive: false },
  { type: EXAMPLE_TYPE, relation: "can_change", sensitive: true },
  { type: EXAMPLE_TYPE, relation: "can_share", sensitive: true },
  { type: EXAMPLE_TYPE, relation: "can_transfer", sensitive: true },
  { type: ORGANISATION_TYPE, relation: "can_transfer_examples", sensitive: true },
];

/** An outbound client for the registration below: it is never called, so any call is a bug. */
const noOutbound: Outbound = {
  request: () => Promise.reject(new Error("the authz registration makes no calls: use access()")),
  close: async () => {},
};

/**
 * The service's authz registration, made at import from the model module alone. `defineService` takes its `declaration`
 * and `events({...})` its `eventsOptions` (the refusal audit type and the `permissions` command target, D-11, D-13); both
 * are needed before the configuration is loaded. It never checks anything: requests use {@link access}, which
 * {@link openAuthz} builds from the loaded settings and secrets with the same relations and model.
 */
export const registration = authz({
  service: "sample",
  outbound: noOutbound,
  settings: { url: "http://registration.invalid", storeId: "registration", modelId: "registration" },
  key: "registration",
  relations,
  model: MODEL,
  serviceDir,
});

let current: Authz | undefined;
let others: { outbound: Outbound; tokens: ServiceTokens } | undefined;

export interface OpenAuthzOptions {
  /** The loaded `authz` settings: where OpenFGA is, and the store and model ids from fga-init. */
  settings: AuthzSettingsType;
  /** The loaded `outbound` settings: breaker, bulkhead and retries per target (S-1). */
  outbound?: OutboundSettingsType;
  /** `uses.permissions.url`, `uses.people.url` and `uses.edge-auth.url`. */
  permissionsUrl: string;
  peopleUrl: string;
  edgeAuthUrl: string;
  /** The OpenFGA preshared key and the service's client secret (see {@link readAuthzSecrets}). */
  key: string;
  clientSecret: string;
  logger: ChassisLogger;
}

/**
 * Builds the authz the routes use: one outbound client with the `openfga`, `permissions`, `people` and `edgeAuth` targets
 * (each behind its own breaker), service tokens from edge-auth, and `authz()`. It makes no call, so the service starts and is
 * ready with OpenFGA down; checks then fail closed with 503 (R-6, D-12). Pass the result to `openDb({ authz })`.
 */
export function openAuthz(opts: OpenAuthzOptions): Authz {
  const outbound = createOutbound({
    targets: {
      openfga: { url: opts.settings.url },
      permissions: { url: opts.permissionsUrl },
      people: { url: opts.peopleUrl },
      edgeAuth: { url: opts.edgeAuthUrl },
    },
    ...(opts.outbound === undefined ? {} : { settings: opts.outbound }),
    report: (r) => opts.logger.warn({ event: r.event, target: r.target }, `breaker open for ${r.target}`),
  });
  const tokens = serviceTokens({ outbound, service: "sample", secret: opts.clientSecret });
  others = { outbound, tokens };
  current = authz({
    service: "sample",
    outbound,
    settings: opts.settings,
    key: opts.key,
    relations,
    model: MODEL,
    serviceDir,
    tokens,
    logger: opts.logger,
  });
  return current;
}

/** The authz the routes use. Routes are declared before it exists, so they look it up when a request arrives. */
export function access(): Authz {
  if (current === undefined) throw new Error("authz is not open: call openAuthz() before serving requests");
  return current;
}

type Request = Parameters<RouteDeclaration["handler"]>[0];
/** Makes the 503 for an answer that could not be had or understood. */
type Unavailable = (why: string) => ProblemException;

/** Asks another service with a service token for the caller's tenant, inside the request's deadline. No answer throws. */
async function ask(request: Request, target: "permissions" | "people", path: string, unavailable: Unavailable): Promise<OutboundResponse> {
  if (others === undefined) throw new Error("authz is not open: call openAuthz() before serving requests");
  const { outbound, tokens } = others;
  const deadline = (request as { [CHASSIS_DEADLINE]?: number })[CHASSIS_DEADLINE] ?? Date.now() + 3_000;
  try {
    const token = await tokens.get(target, request.caller?.tenant ?? "");
    return await outbound.request(target, {
      method: "GET",
      path,
      headers: { [INTERNAL_TOKEN_HEADER]: token, accept: "application/json", "x-chassis-correlation-id": request.correlationId ?? request.id },
      remainingMs: deadline - Date.now(),
    });
  } catch (error) {
    if (error instanceof OutboundDeadline) throw new ProblemException(problem("deadline-exceeded", 504, { retryable: false }));
    throw unavailable(`${target} unavailable`);
  }
}

/** The body of a 200 in the shape asked for; anything else throws. */
function understood<S extends TSchema>(schema: S, target: string, response: OutboundResponse, unavailable: Unavailable): Static<S> {
  if (response.status !== 200) throw unavailable(`${target} answered ${response.status}`);
  let answer: unknown;
  try {
    answer = JSON.parse(response.body.toString("utf8"));
  } catch {
    throw unavailable("the answer is not JSON");
  }
  if (!Value.Check(schema, answer)) throw unavailable("the answer has an unexpected shape");
  return answer as Static<S>;
}

/** One page of the grants on an object, in the relations the model lets be granted. A `nextPageToken` means there are more. */
const GrantPage = Type.Object({
  items: Type.Array(Type.Object({ relation: Type.Union([Type.Literal("tenant"), Type.Literal("owner"), Type.Literal("viewer")]), user: Type.String({ minLength: 1 }) })),
  nextPageToken: Type.Optional(Type.String({ minLength: 1 })),
});

/**
 * The grants on one object, from permissions' `GET /v1/grants`. That call names no person, so the route must check first
 * that the caller may see them. A list that cannot be had or understood throws (503, retryable); it is never read as "nobody".
 */
export async function grantsOn(request: Request, object: string, page: { pageSize: number; pageToken?: string }): Promise<Static<typeof GrantPage>> {
  const { pageSize, pageToken } = page;
  const query = new URLSearchParams({ object, pageSize: String(pageSize), ...(pageToken === undefined ? {} : { pageToken }) });
  const unavailable: Unavailable = (why) =>
    new ProblemException(problem("authz-unavailable", 503, { detail: `the list of who has access could not be read (${why})`, retryable: true }));
  const response = await ask(request, "permissions", `/v1/grants?${query.toString()}`, unavailable);
  // The object is this service's own, so the only part of the query a caller can get wrong is the page token.
  if (response.status === 400 && pageToken !== undefined) throw new ProblemException(problem("invalid-page-token", 400));
  return understood(GrantPage, "permissions", response, unavailable);
}

/** One page of the objects someone holds a relation on. */
const HeldPage = Type.Object({ items: Type.Array(Type.Object({ object: Type.String() })), nextPageToken: Type.Optional(Type.String({ minLength: 1 })) });

/**
 * The ids of the examples a person owns, from permissions' `GET /v1/grants/held`, which may name some that are deleted by now.
 * As with {@link grantsOn}, the route must check first that the caller may see them, and a list that cannot be had throws.
 */
export async function ownedBy(request: Request, person: string, page: { pageSize: number; pageToken?: string }): Promise<{ ids: string[]; nextPageToken?: string }> {
  const { pageSize, pageToken } = page;
  const query = new URLSearchParams({ user: `user:${person}`, relation: "owner", type: EXAMPLE_TYPE, pageSize: String(pageSize), ...(pageToken === undefined ? {} : { pageToken }) });
  const unavailable: Unavailable = (why) =>
    new ProblemException(problem("authz-unavailable", 503, { detail: `the list of what this person owns could not be read (${why})`, retryable: true }));
  const response = await ask(request, "permissions", `/v1/grants/held?${query.toString()}`, unavailable);
  if (response.status === 400 && pageToken !== undefined) throw new ProblemException(problem("invalid-page-token", 400));
  const { items, nextPageToken } = understood(HeldPage, "permissions", response, unavailable);
  return { ids: items.map((i) => i.object.slice(EXAMPLE_TYPE.length + 1)), ...(nextPageToken === undefined ? {} : { nextPageToken }) };
}

/**
 * Refuses (403, audited) anyone but an admin of the caller's own organisation, and then an admin whose session didn't use
 * two-step sign-in (403 `two-step-needed`, plan 3.6). edge-auth puts `two-step` in the token's scope when it did.
 */
export async function requireAdmin(request: Request): Promise<void> {
  const tenant = request.caller?.tenant ?? "";
  await access().require(request, "can_transfer_examples", { type: ORGANISATION_TYPE, id: tenant, tenant });
  if (!request.caller?.scope.split(" ").includes("two-step")) {
    throw new ProblemException(problem("two-step-needed", 403, { detail: "Admins need to sign in with two steps." }));
  }
}

/**
 * Whether the person is an active member of the caller's organisation, from people's `GET /v1/people/{id}/active`. An
 * answer that cannot be had or understood, as when Keycloak is down, throws (503, retryable); it is never read as "no".
 */
export async function isActiveColleague(request: Request, person: string): Promise<boolean> {
  const unavailable: Unavailable = (why) =>
    new ProblemException(problem("unavailable", 503, { detail: `whether this person is an active colleague could not be checked (${why})`, retryable: true }));
  const response = await ask(request, "people", `/v1/people/${encodeURIComponent(person)}/active`, unavailable);
  return understood(Type.Object({ active: Type.Boolean() }), "people", response, unavailable).active;
}

/** Reads the OpenFGA key and the client secret the platform mounts for this service. */
export function readAuthzSecrets(secretsRoot = "/run/secrets/chassis"): { key: string; clientSecret: string } {
  return {
    key: readFileSync(join(secretsRoot, OPENFGA_KEY_SECRET), "utf8"),
    clientSecret: readFileSync(join(secretsRoot, CLIENT_SECRET), "utf8"),
  };
}
