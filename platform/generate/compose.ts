import { createHash } from 'node:crypto';
import { Scalar, stringify } from 'yaml';
import { dbName } from './db-name.ts';
import {
  EDGE_AUTH,
  PG_INIT_SECRETS_DIR,
  PG_INIT_SERVICES,
  PG_SUPERUSER_SECRET,
  PLATFORM_SERVICES,
  POSTGRES_IMAGE,
  PUBLIC_URL,
  edgeAuthJwksUrl,
  type PlatformService,
} from './platform-services.ts';
import { REALM_NAME } from './realm.ts';
import { routeKey, servedRoutes, type Declarations } from './inputs.ts';
import { PLATFORM_INDEX_FILE, PLATFORM_INDEX_MOUNT } from './platform-index.ts';
import { eventServices, kafkaUser, subscribingServices } from './kafka-init.ts';

/** D-10: every declared secret is mounted here, long form. */
export const SECRET_DIR = '/run/secrets/chassis';
const HEALTH_BIN = '/app/node_modules/@outer-pale/chassis-core/bin/health.js';
const OTLP_ENDPOINT = 'http://otel-collector:4318';
// Same address as compose.base.yaml's x-logging, so FLUENT_PORT moves every service's logs together.
const FLUENTD_ADDRESS = 'tcp://127.0.0.1:${FLUENT_PORT:-24224}';

/** D-28, D-30: OpenFGA's preshared key, the per-service client secrets, and the ids fga-init writes (design-checkpoint 4.10). */
export const OPENFGA_KEY_SECRET = 'openfga-key';
/** Phase 1's preshared key file, written by scripts/secrets-init (platform/secrets.base.yaml). */
const OPENFGA_PRESHARED_KEY_FILE = 'openfga_preshared_key';
export const FGA_ENV_FILE = './generated/fga.env';
const clientSecret = (service: string): string => `client-${service}`;
/** The services that read fga.env and the key: those declaring `authz`, and `permissions`, which writes the relationships. */
const usesOpenFga = (d: Declarations): boolean => d.authz !== undefined || d.service.name === 'permissions';

export const HASH_LABEL = 'setpiece.config-hash';

/** D-06: one path in every container; Compose maps a different file to it in the service and in `<svc>-migrate`. */
export const DB_PASSWORD_TARGET = `${SECRET_DIR}/db-password`;
/** The service's own binary and entry file in the template image (02-15); `chassis migrate` imports it to read its name. */
const CHASSIS_BIN = '/app/node_modules/@outer-pale/chassis-core/bin/chassis.js';

/** sha256 over the named files' content, each preceded by its path and length so parts cannot run together. */
function configHash(paths: string[], readFile: (path: string) => string): string {
  const h = createHash('sha256');
  for (const p of paths) {
    const body = readFile(p);
    h.update(`${p}\0${Buffer.byteLength(body)}\0`).update(body);
  }
  return h.digest('hex');
}

export const imageVar = (service: string): string => `IMAGE_${service.toUpperCase().replace(/-/g, '_')}`;

/** Quoted so no YAML 1.1 reader takes `65532:65532` for a base-60 number. */
function quoted(value: string): Scalar {
  const s = new Scalar(value);
  s.type = 'QUOTE_DOUBLE';
  return s;
}

/** The 4.12b hardening keys every generated container carries, one-shots included. */
function hardening(memLimit: string): Record<string, unknown> {
  return {
    cap_drop: ['ALL'],
    security_opt: ['no-new-privileges:true'],
    user: quoted('65532:65532'),
    read_only: true,
    tmpfs: ['/tmp'],
    mem_limit: memLimit,
    pids_limit: 256,
  };
}

/** Ack on: Docker's port proxy accepts while the Collector starts and drops what it got (REQ-3.10). */
function logging(tag: string): Record<string, unknown> {
  return {
    driver: 'fluentd',
    options: { 'fluentd-address': FLUENTD_ADDRESS, 'fluentd-async': 'true', 'fluentd-request-ack': 'true', mode: 'non-blocking', tag },
  };
}

/** `<svc>-migrate` (D-09, D-12): the service's own image runs `chassis migrate` as `<db>_owner`, on services only. */
function migrateEntry(d: Declarations): Record<string, unknown> {
  const name = d.service.name;
  return {
    image: `\${${imageVar(name)}:?}`,
    entrypoint: ['/nodejs/bin/node'],
    command: [CHASSIS_BIN, 'migrate', '--service', '/app/src/main.ts', '--dir', '/app'],
    restart: quoted('no'),
    networks: ['services'],
    depends_on: { [PG_INIT_SERVICES]: { condition: 'service_completed_successfully' } },
    ...hardening('256m'),
    logging: logging(`${name}-migrate`),
    secrets: [{ source: `${dbName(name)}_owner`, target: DB_PASSWORD_TARGET }],
  };
}

/**
 * `<svc>-connector` (D-21, E7-G-7): the platform init image puts connect/<svc>.json into Connect and waits until it runs.
 * It is the only generated container on `data`, where Connect's unauthenticated REST API lives (K-6, 4.12), and it
 * mounts no secret: the connector's own passwords are read by Connect itself.
 */
function connectorEntry(d: Declarations, readFile: (path: string) => string): Record<string, unknown> {
  const name = d.service.name;
  const file = `connect/${name}.json`;
  const dependsOn: Record<string, unknown> = { 'kafka-init': { condition: 'service_completed_successfully' } };
  if (d.database) dependsOn[`${name}-migrate`] = { condition: 'service_completed_successfully' };
  dependsOn.connect = { condition: 'service_healthy' };
  return {
    image: '${IMAGE_INIT:?}',
    // The init image's ENTRYPOINT is connector-up.sh, so the command is only its two arguments (found by the 04-26 chain job).
    command: [`cdc-${name}`, `/${file}`],
    restart: quoted('no'),
    networks: ['data'],
    depends_on: dependsOn,
    environment: { CONNECT_URL: 'http://connect:8083', CONNECTOR_TIMEOUT_S: '120' },
    ...hardening('64m'),
    logging: logging(`${name}-connector`),
    volumes: [{ type: 'bind', source: `./${file}`, target: `/${file}`, read_only: true }],
    labels: { [HASH_LABEL]: configHash([file], readFile) },
  };
}

const DB_ROLES = ['owner', 'app', 'cdc'] as const;
const INIT_SQL = 'pg/init.sql';
const KAFKA_INIT = 'kafka/init.sh';

/** Top-level secret names for one database: a password and a verifier per role. */
const passwordSecret = (db: string, role: string): string => `${db}_${role}`;
const verifierSecret = (db: string, role: string): string => `${db}_${role}_scram`;

/**
 * `pg-init-services` (D-11, D-14): runs the generated `pg/init.sql` as the superuser from the verifier files,
 * on services only. It reads the superuser password from a mounted file inside `sh -c`, so no password
 * reaches the Compose file, the environment or the process list (T-03-43). `$$` is Compose's escape for `$`.
 */
function pgInitEntry(databases: string[], readFile: (path: string) => string): Record<string, unknown> {
  return {
    image: POSTGRES_IMAGE,
    entrypoint: ['sh', '-c'],
    command: [
      `PGPASSWORD="$$(cat /run/secrets/${PG_SUPERUSER_SECRET})" exec psql -v ON_ERROR_STOP=1 -h postgres -U postgres -f /pg/init.sql`,
    ],
    restart: quoted('no'),
    networks: ['services'],
    depends_on: { postgres: { condition: 'service_healthy' } },
    ...hardening('128m'),
    logging: logging(PG_INIT_SERVICES),
    secrets: [
      PG_SUPERUSER_SECRET,
      ...databases.flatMap((db) =>
        DB_ROLES.map((r) => ({ source: verifierSecret(db, r), target: `${PG_INIT_SECRETS_DIR}/${db}_${r}.scram` })),
      ),
    ],
    volumes: [{ type: 'bind', source: './pg/init.sql', target: '/pg/init.sql', read_only: true }],
    labels: { [HASH_LABEL]: configHash([INIT_SQL], readFile) },
  };
}

/**
 * `kafka-init` and `connect` are base-file services; these overrides only add what the generator knows (D-18, design-checkpoint 4.10 step 3).
 * `kafka-init` gets the generated script and each subscribing service's `svc-<name>` password; Connect gets each events-using
 * service's `<db>_cdc` password at the path the connector's `${dir:/run/secrets:<db>_cdc}` reads.
 */
function kafkaInitOverride(declarations: Declarations[], readFile: (path: string) => string): Record<string, unknown> {
  return {
    secrets: subscribingServices(declarations).map((d) => ({ source: kafkaUser(d.service.name), target: `/run/secrets/${kafkaUser(d.service.name)}` })),
    volumes: [{ type: 'bind', source: `./${KAFKA_INIT}`, target: '/kafka/init.sh', read_only: true }],
    labels: { [HASH_LABEL]: configHash([KAFKA_INIT], readFile) },
  };
}

function connectOverride(declarations: Declarations[]): Record<string, unknown> {
  return {
    secrets: eventServices(declarations).map((d) => {
      const name = passwordSecret(dbName(d.service.name), 'cdc');
      return { source: name, target: `/run/secrets/${name}` };
    }),
  };
}

function entry(
  d: Declarations,
  extra: PlatformService | undefined,
  readFile: (path: string) => string,
  callers: string[],
): Record<string, unknown> {
  const name = d.service.name;
  const environment: Record<string, string> = {
    OTEL_EXPORTER_OTLP_ENDPOINT: OTLP_ENDPOINT,
    OTEL_SERVICE_NAME: name,
    // 06-07: the SDK's default is 60 s; 15 s puts a breaker or lag point in Grafana well inside each alert's `for`.
    OTEL_METRIC_EXPORT_INTERVAL: '15000',
  };
  if (name === EDGE_AUTH.service) {
    environment.EDGE_AUTH_ISSUER = EDGE_AUTH.issuer;
    environment.KEYCLOAK_ISSUER = `${PUBLIC_URL}/realms/${REALM_NAME}`;
  } else {
    // 02-04's override rule: auth.issuer -> AUTH__ISSUER, auth.jwksUrl -> AUTH__JWKS_URL.
    environment.AUTH__ISSUER = EDGE_AUTH.issuer;
    environment.AUTH__JWKS_URL = edgeAuthJwksUrl();
  }
  Object.assign(environment, extra?.environment);
  const out: Record<string, unknown> = {
    image: `\${${imageVar(name)}:?}`,
    restart: 'unless-stopped',
    networks: ['services'],
    environment,
    healthcheck: {
      // The distroless image has no node on PATH, so the health check names it in full (02-15 deviation 5).
      test: ['CMD', '/nodejs/bin/node', HEALTH_BIN],
      interval: '5s',
      retries: 3,
      start_period: '60s',
    },
    stop_grace_period: '30s',
    ...hardening('256m'),
    logging: logging(name),
  };
  // Pitfall 8: openfga is never a start dependency; an unreachable OpenFGA makes checks fail closed at run time (D-28).
  const dependsOn: Record<string, unknown> = Object.fromEntries([...d.uses].filter((u) => u !== 'openfga').sort().map((u) => [u, { condition: 'service_healthy' }]));
  const secrets: { source: string; target: string }[] = [...new Set([...d.secrets, ...(extra?.secrets ?? [])])]
    .sort()
    .map((s) => ({ source: s, target: `${SECRET_DIR}/${s}` }));
  if (d.events) dependsOn[`${name}-connector`] = { condition: 'service_completed_successfully' };
  if (d.database) {
    // D-06, D-09: the service waits for its migrations and holds only `<db>_app`'s password.
    dependsOn[`${name}-migrate`] = { condition: 'service_completed_successfully' };
    secrets.push({ source: `${dbName(name)}_app`, target: DB_PASSWORD_TARGET });
  }
  if (Object.keys(dependsOn).length > 0) out.depends_on = dependsOn;
  if (d.events && d.events.subscriptions.length > 0) {
    // D-28: the service's own Kafka password, at the one path chassis-events reads.
    secrets.push({ source: kafkaUser(name), target: `${SECRET_DIR}/kafka-password` });
  }
  if (usesOpenFga(d)) {
    // required: false, so `docker compose config` works on a clean checkout before fga-init has written the file (R3-2).
    out.env_file = [{ path: FGA_ENV_FILE, required: false }];
    secrets.push({ source: OPENFGA_KEY_SECRET, target: `${SECRET_DIR}/${OPENFGA_KEY_SECRET}` });
  }
  // D-28: a service that declares calls holds only its own client secret; edge-auth holds all of them.
  if (d.calls.length > 0) secrets.push({ source: clientSecret(name), target: `${SECRET_DIR}/client-secret` });
  if (name === EDGE_AUTH.service) {
    for (const c of callers) secrets.push({ source: clientSecret(c), target: `${SECRET_DIR}/clients/${c}` });
  }
  if (secrets.length > 0) out.secrets = secrets;
  if (extra?.networks) out.networks = extra.networks;
  if (extra?.dependsOn) out.depends_on = { ...(out.depends_on as object), ...extra.dependsOn };
  // D-23, R12-R1: every service reads the platform index and is recreated when it changes, so it is always mounted and hashed.
  out.volumes = [
    ...(extra?.mounts ?? []).map((m) => ({ type: 'bind', source: m.source, target: m.target, read_only: true })),
    { type: 'bind', source: `./${PLATFORM_INDEX_FILE}`, target: PLATFORM_INDEX_MOUNT, read_only: true },
  ];
  out.labels = { [HASH_LABEL]: configHash([...(extra?.hashFiles ?? []), PLATFORM_INDEX_FILE], readFile) };
  return out;
}

/** compose.services.yaml: one hardened entry per declared service. */
export function buildCompose(
  declarations: Declarations[],
  readFile: (path: string) => string,
  table: Record<string, PlatformService> = PLATFORM_SERVICES,
): string {
  const edge = declarations.find((d) => d.service.name === EDGE_AUTH.service);
  if (edge && !edge.http.routes.some((r) => routeKey(r) === EDGE_AUTH.jwksRoute)) {
    throw new Error(`edge-auth does not declare "${EDGE_AUTH.jwksRoute}", the route every service's JWKS URL points at`);
  }
  // D-10: a declared secret may not share a generated database secret's name, or it would mount that password.
  const reserved = new Set<string>([PG_SUPERUSER_SECRET, OPENFGA_KEY_SECRET, ...declarations.map((d) => clientSecret(d.service.name))]);
  for (const d of declarations) {
    if (!d.database) continue;
    for (const r of DB_ROLES) {
      reserved.add(passwordSecret(dbName(d.service.name), r));
      reserved.add(verifierSecret(dbName(d.service.name), r));
    }
  }
  for (const d of subscribingServices(declarations)) reserved.add(kafkaUser(d.service.name));
  for (const d of declarations) {
    for (const s of d.secrets) {
      if (reserved.has(s)) {
        throw new Error(`${d.service.name} declares secret "${s}", which is a generated database secret name (D-10); rename it`);
      }
    }
  }
  const services: Record<string, unknown> = {};
  const callers = declarations.filter((d) => d.calls.length > 0).map((d) => d.service.name);
  for (const d of declarations) {
    services[d.service.name] = entry(d, table[d.service.name], readFile, callers);
    if (d.database) services[`${d.service.name}-migrate`] = migrateEntry(d);
    if (d.events) services[`${d.service.name}-connector`] = connectorEntry(d, readFile);
  }
  for (const [name, extra] of Object.entries(table)) {
    if (extra.labelsOnly) services[name] = { labels: { [HASH_LABEL]: configHash(extra.hashFiles, readFile) } };
  }
  // Kong resolves each upstream's target name once when it loads kong.yaml and keeps a failed lookup, so a service that
  // starts after Kong (sample waits for its migrations and connector) gets 503 until Kong restarts. Start Kong after them.
  const routed = declarations.filter((d) => servedRoutes(d).length > 0).map((d) => d.service.name);
  if (routed.length > 0 && services.kong) {
    (services.kong as Record<string, unknown>).depends_on = Object.fromEntries(routed.map((n) => [n, { condition: 'service_healthy' }]));
  }
  const withDb = declarations.filter((d) => d.database).map((d) => dbName(d.service.name));
  const secrets: Record<string, unknown> = {};
  if (withDb.length > 0) {
    services[PG_INIT_SERVICES] = pgInitEntry(withDb, readFile);
    // `docker compose config` must resolve every file the generated services mount; the superuser secret stays with the base file.
    for (const db of withDb) {
      for (const r of DB_ROLES) {
        // A generated service container mounts owner or app only; cdc's password reaches Connect alone (below).
        if (r !== 'cdc') secrets[passwordSecret(db, r)] = { file: `./secrets/${passwordSecret(db, r)}` };
        secrets[verifierSecret(db, r)] = { file: `./secrets/${passwordSecret(db, r)}.scram` };
      }
    }
  }
  const withEvents = eventServices(declarations);
  if (withEvents.length > 0) {
    services['kafka-init'] = kafkaInitOverride(declarations, readFile);
    services.connect = connectOverride(declarations);
    for (const d of withEvents) {
      const cdc = passwordSecret(dbName(d.service.name), 'cdc');
      secrets[cdc] = { file: `./secrets/${cdc}` };
    }
    for (const d of subscribingServices(declarations)) secrets[kafkaUser(d.service.name)] = { file: `./secrets/${kafkaUser(d.service.name)}` };
  }
  for (const c of callers) secrets[clientSecret(c)] = { file: `./secrets/${clientSecret(c)}` };
  if (declarations.some(usesOpenFga)) secrets[OPENFGA_KEY_SECRET] = { file: `./secrets/${OPENFGA_PRESHARED_KEY_FILE}` };
  const doc = Object.keys(secrets).length > 0 ? { services, secrets } : { services };
  return `# GENERATED by pnpm platform:generate from contracts/*/declarations.json. Do not edit.\n${stringify(doc, { lineWidth: 0 })}`;
}
