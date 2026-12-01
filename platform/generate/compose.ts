import { createHash } from 'node:crypto';
import { Scalar, stringify } from 'yaml';
import { dbName } from './db-name.ts';
import { EDGE_AUTH, PG_INIT_SERVICES, PLATFORM_SERVICES, edgeAuthJwksUrl, type PlatformService } from './platform-services.ts';
import { routeKey, type Declarations } from './inputs.ts';

/** D-10: every declared secret is mounted here, long form. */
export const SECRET_DIR = '/run/secrets/chassis';
const HEALTH_BIN = '/app/node_modules/@outer-pale/chassis-core/bin/health.js';
const OTLP_ENDPOINT = 'http://otel-collector:4318';
const FLUENTD_ADDRESS = '127.0.0.1:24224';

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

function logging(tag: string): Record<string, unknown> {
  return { driver: 'fluentd', options: { 'fluentd-address': FLUENTD_ADDRESS, 'fluentd-async': 'true', mode: 'non-blocking', tag } };
}

/** `<svc>-migrate` (D-09, D-12): the service's own image runs `chassis migrate` as `<db>_owner`, on services only. */
function migrateEntry(d: Declarations): Record<string, unknown> {
  const name = d.service.name;
  return {
    image: `\${${imageVar(name)}:?}`,
    entrypoint: ['/nodejs/bin/node'],
    command: [CHASSIS_BIN, 'migrate', '--service', '/app/src/main.ts', '--dir', '/app'],
    restart: 'no',
    networks: ['services'],
    depends_on: { [PG_INIT_SERVICES]: { condition: 'service_completed_successfully' } },
    ...hardening('256m'),
    logging: logging(`${name}-migrate`),
    secrets: [{ source: `${dbName(name)}_owner`, target: DB_PASSWORD_TARGET }],
  };
}

function entry(d: Declarations, extra: PlatformService | undefined, readFile: (path: string) => string): Record<string, unknown> {
  const name = d.service.name;
  const environment: Record<string, string> = {
    OTEL_EXPORTER_OTLP_ENDPOINT: OTLP_ENDPOINT,
    OTEL_SERVICE_NAME: name,
  };
  if (name === EDGE_AUTH.service) {
    environment.EDGE_AUTH_ISSUER = EDGE_AUTH.issuer;
  } else {
    // 02-04's override rule: auth.issuer -> AUTH__ISSUER, auth.jwksUrl -> AUTH__JWKS_URL.
    environment.AUTH__ISSUER = EDGE_AUTH.issuer;
    environment.AUTH__JWKS_URL = edgeAuthJwksUrl();
  }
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
  const dependsOn: Record<string, unknown> = Object.fromEntries([...d.uses].sort().map((u) => [u, { condition: 'service_healthy' }]));
  const secrets: { source: string; target: string }[] = [...new Set([...d.secrets, ...(extra?.secrets ?? [])])]
    .sort()
    .map((s) => ({ source: s, target: `${SECRET_DIR}/${s}` }));
  if (d.database) {
    // D-06, D-09: the service waits for its migrations and holds only `<db>_app`'s password.
    dependsOn[`${name}-migrate`] = { condition: 'service_completed_successfully' };
    secrets.push({ source: `${dbName(name)}_app`, target: DB_PASSWORD_TARGET });
  }
  if (Object.keys(dependsOn).length > 0) out.depends_on = dependsOn;
  if (secrets.length > 0) out.secrets = secrets;
  if (extra) {
    if (extra.networks) out.networks = extra.networks;
    if (extra.dependsOn) out.depends_on = { ...(out.depends_on as object), ...extra.dependsOn };
    if (extra.mounts) {
      out.volumes = extra.mounts.map((m) => ({ type: 'bind', source: m.source, target: m.target, read_only: true }));
    }
    out.labels = { [HASH_LABEL]: configHash(extra.hashFiles, readFile) };
  }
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
  const services: Record<string, unknown> = {};
  for (const d of declarations) {
    services[d.service.name] = entry(d, table[d.service.name], readFile);
    if (d.database) services[`${d.service.name}-migrate`] = migrateEntry(d);
  }
  for (const [name, extra] of Object.entries(table)) {
    if (extra.labelsOnly) services[name] = { labels: { [HASH_LABEL]: configHash(extra.hashFiles, readFile) } };
  }
  const doc = { services };
  return `# GENERATED by pnpm platform:generate from contracts/*/declarations.json. Do not edit.\n${stringify(doc, { lineWidth: 0 })}`;
}
