import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { assertRouteTemplate, escapeLuaString } from './lua-escape.ts';
import { routeKey, servedRoutes, type Declarations, type Route } from './inputs.ts';

const PRE_LUA = readFileSync(join(import.meta.dirname, 'lua/pre.lua'), 'utf8');
const POST_LUA = readFileSync(join(import.meta.dirname, 'lua/post.lua'), 'utf8');
const EVEN_RESET_LUA = readFileSync(join(import.meta.dirname, 'lua/even-reset.lua'), 'utf8');

/** Default per-route limit (requests per minute, per client address). */
export const RATE_LIMIT_PER_MINUTE = 600;
/** R-7: the gateway waits the route's budget plus one second. */
const GATEWAY_EXTRA_MS = 1000;
const OTLP_TRACES_ENDPOINT = 'http://otel-collector:4318/v1/traces';

function postLua(route: string): string {
  assertRouteTemplate(route);
  return POST_LUA.replace('__ROUTE__', () => escapeLuaString(route));
}

/** `/v1/examples/{id}` becomes `~/v1/examples/(?<id>[^/]+)$` (RESEARCH A7). */
export function kongPath(template: string): string {
  const body = template
    .split('/')
    .map((seg) => {
      const m = /^\{([A-Za-z][A-Za-z0-9_]*)\}$/.exec(seg);
      return m ? `(?<${m[1]}>[^/]+)` : seg.replace(/\./g, '\\.');
    })
    .join('/');
  return `~${body}$`;
}

function routeName(service: string, r: Route): string {
  const slug = `${r.method}${r.path}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  // The slug is for people; the hash of the exact method and template keeps `/a-b` and `/a_b` or `/x/id` and `/x/{id}` apart.
  const hash = createHash('sha256').update(routeKey(r)).digest('hex').slice(0, 8);
  return `${service}-${slug}-${hash}`;
}

/** Keycloak's own routes (design-checkpoint 4.6): three scoped prefixes, rate-limited, no identity Lua. */
const KEYCLOAK_REALM = 'setpiece';
const LOGIN_ACTIONS = `/realms/${KEYCLOAK_REALM}/login-actions/`;
const KEYCLOAK_PREFIXES = [
  `/realms/${KEYCLOAK_REALM}/protocol/openid-connect/`,
  LOGIN_ACTIONS,
  '/resources/',
];

/** Every answer to the forgotten-password form comes this long after it was sent (lua/even-reset.lua), so that sending
 * an email doesn't show in the time taken. Longer than one wait on the mail server (realm.ts, SMTP_TIMEOUT_MS). */
export const RESET_ANSWER_AFTER_S = 4;

/** The forgotten-password form has a route of its own for its limit, per client address. Each one can send an email, and
 * holds a Keycloak thread while it does, so many at once would fill an inbox or slow sign-in for everyone. */
export const RESET_LIMIT = { minute: 10, hour: 30 };
/** Resets each Kong worker has in progress at once, from everyone. Below Keycloak's 20 database connections. */
export const RESETS_AT_ONCE = 5;
const RESET_FORM = { path: `${LOGIN_ACTIONS}reset-credentials`, methods: ['POST'], limit: RESET_LIMIT };

function keycloakService(): unknown {
  return {
    name: 'keycloak',
    host: 'keycloak',
    port: 8080,
    retries: 0,
    routes: [...KEYCLOAK_PREFIXES.map((path) => ({ path, methods: undefined, limit: { minute: RATE_LIMIT_PER_MINUTE } })), RESET_FORM].map(({ path, methods, limit }) => ({
      name: `keycloak-${path.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
      paths: [path],
      ...(methods && { methods }),
      strip_path: false,
      plugins: [
        { name: 'rate-limiting', config: { policy: 'local', ...limit } },
        ...(path.startsWith(LOGIN_ACTIONS)
          ? [{ name: 'post-function', config: { access: [EVEN_RESET_LUA.replace('__ANSWER_AFTER_S__', String(RESET_ANSWER_AFTER_S)).replace('__AT_ONCE__', String(RESETS_AT_ONCE))] } }]
          : []),
      ],
    })),
  };
}

/** A path no route serves gets a chassis Problem, not Kong's own `{"message":"no Route matched"}` (ADR 0023; skeleton
 * review L4). Kong 3 tries regex paths before prefix paths, and `/` is the shortest prefix, so this matches only what nothing
 * else does. It has no service and never reaches an upstream. */
function noRouteMatched(): unknown {
  return {
    name: 'no-route-matched',
    paths: ['/'],
    strip_path: false,
    plugins: [
      { name: 'rate-limiting', config: { policy: 'local', minute: RATE_LIMIT_PER_MINUTE } },
      {
        name: 'request-termination',
        config: {
          status_code: 404,
          content_type: 'application/problem+json',
          body: JSON.stringify({
            type: 'https://outer-pale.github.io/set-piece-project/problems/not-found',
            title: 'Not Found',
            status: 404,
            code: 'not-found',
            retryable: false,
          }),
        },
      },
    ],
  };
}

export class DuplicateRouteError extends Error {
  constructor(method: string, path: string, first: string, second: string) {
    super(`${method} ${path} is declared by both ${first} and ${second}; Kong would route it to only one of them`);
    this.name = 'DuplicateRouteError';
  }
}

/** Two services may not serve the same method and path; parameter names do not make a path different. */
function assertNoDuplicateRoutes(declarations: Declarations[]): void {
  const seen = new Map<string, string>();
  for (const d of declarations) {
    for (const r of servedRoutes(d)) {
      const key = `${r.method} ${r.path.replace(/\{[^}/]*\}/g, '{}')}`;
      const first = seen.get(key);
      if (first !== undefined && first !== d.service.name) {
        throw new DuplicateRouteError(r.method, r.path, first, d.service.name);
      }
      seen.set(key, d.service.name);
    }
  }
}

/** kong/access-log.conf, which compose.base.yaml mounts. A file, because Coolify refuses `$` patterns in a setting. */
export const KONG_ACCESS_LOG = `# Generated by platform/generate/kong.ts.
# Kong's access log format (KONG_NGINX_HTTP_INCLUDE in compose.base.yaml). It leaves out the query and the Referer, because an
# emailed link carries its token in the query and an invite's works for 7 days (plan 3.4). nginx's error log can't be
# changed this way: it still has the whole address when an upstream can't be reached.
map $request_uri $log_path { "~^(?<p>[^?]*)" $p; }
log_format setpiece '$remote_addr - $remote_user [$time_local] "$request_method $log_path $server_protocol" '
                    '$status $body_bytes_sent "$http_user_agent" kong_request_id: "$request_id"';
`;

/** kong/kong.yaml for Kong 3.9 DB-less, from declarations. Plugin order is by Kong priority, not list order. */
export function buildKong(declarations: Declarations[]): string {
  assertNoDuplicateRoutes(declarations);
  const upstreams: unknown[] = [];
  const services: unknown[] = [];
  for (const d of declarations) {
    const served = servedRoutes(d);
    if (served.length === 0) continue;
    const name = d.service.name;
    upstreams.push({
      name,
      healthchecks: {
        active: {
          type: 'http',
          http_path: '/readyz',
          healthy: { interval: 5, successes: 2 },
          unhealthy: { interval: 5, http_failures: 2, http_statuses: [500, 502, 503], tcp_failures: 2, timeouts: 2 },
        },
        // Not 503: a service answers 503 retryable when a dependency it calls is down (OpenFGA, permissions), and
        // Kong's default list would then take the whole service out and answer every route with its own 503 (plan 05-31).
        // Not 500 either: three handler errors (a bug one request can trigger) would take the single target out for
        // every tenant (skeleton review M24; Phase 6 D-14). Only the gateway-side failures count: 502 and 504.
        // A down service is still taken out by its TCP failures and by the active /readyz check.
        passive: { unhealthy: { http_failures: 3, http_statuses: [502, 504], tcp_failures: 2, timeouts: 2 } },
      },
      targets: [{ target: `${name}:${d.http.port}` }],
    });
    const timeouts = [...new Set(served.map((r) => r.timeoutMs))].sort((a, b) => a - b);
    for (const timeoutMs of timeouts) {
      const ms = timeoutMs + GATEWAY_EXTRA_MS;
      services.push({
        name: `${name}-t${timeoutMs}`,
        host: name,
        port: d.http.port,
        retries: 0,
        connect_timeout: ms,
        read_timeout: ms,
        write_timeout: ms,
        routes: served
          .filter((r) => r.timeoutMs === timeoutMs)
          .map((r) => ({
            name: routeName(name, r),
            methods: [r.method],
            paths: [kongPath(r.path)],
            strip_path: false,
            plugins: [
              { name: 'pre-function', config: { access: [PRE_LUA] } },
              { name: 'rate-limiting', config: { policy: 'local', minute: RATE_LIMIT_PER_MINUTE } },
              { name: 'post-function', config: { access: [postLua(routeKey(r))] } },
              // Status codes and latency feed the gateway recording rules (plan 07-06, E09 REQ-06); Kong 3.9 has both off by default.
              { name: 'prometheus', config: { status_code_metrics: true, latency_metrics: true } },
              { name: 'opentelemetry', config: { traces_endpoint: OTLP_TRACES_ENDPOINT } },
            ],
          })),
      });
    }
  }
  services.push(keycloakService());
  const doc: Record<string, unknown> = { _format_version: '3.0' };
  if (upstreams.length > 0) doc.upstreams = upstreams;
  doc.services = services;
  doc.routes = [noRouteMatched()];
  return `# GENERATED by pnpm platform:generate from contracts/*/declarations.json. Do not edit.\n${stringify(doc, { lineWidth: 0 })}`;
}
