/** One source for both sides of D-06: edge-auth's issuer and where every other service reads its keys. */
export const EDGE_AUTH = {
  service: 'edge-auth',
  issuer: 'http://edge-auth:8080',
  jwksPath: '/.well-known/jwks.json',
  jwksRoute: 'GET /.well-known/jwks.json',
} as const;

/**
 * Keycloak's public URL, the `iss` of a person's token (design-checkpoint 4.12: iss is the public URL, KC_HOSTNAME).
 * Compose fills it from PUBLIC_URL, the same variable that sets Keycloak's KC_HOSTNAME in compose.base.yaml.
 */
export const PUBLIC_URL = '${PUBLIC_URL:-https://localhost}';

export const edgeAuthJwksUrl = (): string => `${EDGE_AUTH.issuer}${EDGE_AUTH.jwksPath}`;

export type Mount = { source: string; target: string };

/**
 * What a service needs that a declaration cannot say (RESEARCH Pattern 3). Merged over the declared entry.
 * `hashFiles` are repository-relative paths; their content decides the `setpiece.config-hash` label,
 * so a changed file recreates the container (design-checkpoint 4.6, "Reloading configuration").
 */
export type PlatformService = {
  /** No declaration exists: the entry is only the labels, merged over the base file's service. */
  labelsOnly?: boolean;
  networks?: string[];
  dependsOn?: Record<string, { condition: 'service_started' | 'service_healthy' | 'service_completed_successfully' }>;
  /** Read-only bind mounts. */
  mounts?: Mount[];
  secrets?: string[];
  /** Settings the operator gives as Compose variables. */
  environment?: Record<string, string>;
  hashFiles: string[];
};

export const PLATFORM_SERVICES: Record<string, PlatformService> = {
  // 4.12 networks, P-1 (the realm must exist and pass the organization check first), 4.6 mounts, the signing key.
  'edge-auth': {
    networks: ['services', 'idp'],
    dependsOn: { 'keycloak-init-check': { condition: 'service_completed_successfully' } },
    mounts: [
      { source: './deploy/tenants.yaml', target: '/etc/edge-auth/tenants.yaml' },
      { source: './edge-auth/clients.json', target: '/etc/edge-auth/clients.json' },
    ],
    secrets: ['edge_auth_signing_key'],
    hashFiles: ['deploy/tenants.yaml', 'edge-auth/clients.json'],
  },
  // The one service besides edge-auth on Keycloak's network (ADR 0014, note of 25 Dec 2026). No dependsOn: it starts and
  // answers 503 with Keycloak down. FIRST_ADMIN is the username of each organisation's first admin (plan 3.2).
  people: { networks: ['services', 'idp'], environment: { FIRST_ADMIN: '${FIRST_ADMIN:-}' }, hashFiles: [] },
  // Kong reads both files from the base file's mounts; only the hash label is added here.
  kong: { labelsOnly: true, hashFiles: ['kong/kong.yaml', 'kong/access-log.conf'] },
};

/**
 * Services the public gateway does not route, whatever their declarations say. sample-sink exists only for the event
 * tests. Its routes stay `callers: person`, because its conformance suite calls them with a person's token.
 */
export const OFF_GATEWAY: ReadonlySet<string> = new Set(['sample-sink']);

/** Postgres's default `max_connections`, used when `compose.base.yaml` sets none (RESEARCH A7). */
export const DEFAULT_MAX_CONNECTIONS = 100;

/**
 * Connections the platform's own users may hold (D-13). Plan 03-13 writes the same pool caps into
 * `compose.base.yaml`: Keycloak's own default of 100 would leave nothing (RESEARCH Pitfall 4).
 */
export const POSTGRES_RESERVED = {
  keycloak: 20,
  openfga: 10,
  pgInit: 2,
  pgInitServices: 2,
  monitor: 3,
  superuser: 3,
} as const;

/** Where `pg-init-services` mounts the `.scram` verifier files (plan 03-11 mounts there). */
export const PG_INIT_SECRETS_DIR = '/run/secrets/pg-init';

/** The one-shot that runs `pg/init.sql` (design-checkpoint 4.3, "Two pg-init containers"). */
export const PG_INIT_SERVICES = 'pg-init-services';

/** compose.base.yaml's Postgres image, postgres:18.7-trixie by digest (plan 03-13, base-consistency test). */
export const POSTGRES_IMAGE = 'postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328';
/** The superuser password secret, defined by compose.base.yaml (plan 03-13, base-consistency test). */
export const PG_SUPERUSER_SECRET = 'postgres_password';
