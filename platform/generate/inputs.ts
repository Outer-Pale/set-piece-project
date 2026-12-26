import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import Value from 'typebox/value';
import { OFF_GATEWAY } from './platform-services.ts';

const schema = JSON.parse(
  readFileSync(join(import.meta.dirname, 'schema/declarations.v1.json'), 'utf8'),
) as object;

export type Route = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  timeoutMs: number;
  auth: 'internal' | 'none-internal';
  callers: 'person' | 'service' | 'both';
  public: false;
  idempotent: boolean;
  acceptsOnBehalfOf?: boolean;
};

export type EventsDeclaration = {
  schemaBase: string;
  aggregates: string[];
  types: { type: string; aggregate: string; kind: 'notification' | 'state'; major: number; rev: number }[];
  commands: { type: string; major: number; rev: number }[];
  audits: { type: string; major: number; rev: number }[];
  subscriptions: { subscriber: string; topic: string; mode: 'inTransaction' | 'outsideTransaction'; types: string[] }[];
  commandTargets: string[];
  acceptsCommandsFrom: string[];
};

export type Declarations = {
  schemaVersion: 1;
  service: { name: string; chassisVersion: string };
  http: { port: number; routes: Route[] };
  database?: { poolMax: number };
  events?: EventsDeclaration;
  uses: string[];
  secrets: string[];
  calls: string[];
  authz?: { model: string; relations: { type: string; relation: string; sensitive: boolean }[] };
};

export class DeclarationsError extends Error {
  readonly errors: string[];
  constructor(errors: string[]) {
    super(`declarations are invalid:\n- ${errors.join('\n- ')}`);
    this.name = 'DeclarationsError';
    this.errors = errors;
  }
}

export type DeclarationsFile = { path: string; text: string };

/** Parses and validates every declarations file against the vendored schema; sorted by service name. */
export function loadDeclarations(files: DeclarationsFile[]): Declarations[] {
  const errors: string[] = [];
  const out: Declarations[] = [];
  for (const file of files) {
    let doc: unknown;
    try {
      doc = JSON.parse(file.text);
    } catch (e) {
      errors.push(`${file.path}: not valid JSON: ${(e as Error).message}`);
      continue;
    }
    const version = (doc as { schemaVersion?: unknown } | null)?.schemaVersion;
    if (version !== 1) {
      errors.push(`${file.path}: unknown schemaVersion ${JSON.stringify(version)}; this generator reads 1`);
      continue;
    }
    const before = errors.length;
    for (const err of Value.Errors(schema, doc)) {
      errors.push(`${file.path}${err.instancePath || '/'}: ${err.message}`);
    }
    if (errors.length > before) continue;
    const d = doc as Declarations;
    d.http.routes.forEach((r, i) => {
      if ((r.public as boolean) === true) {
        errors.push(`${file.path}/http/routes/${i}: public routes are refused (design-checkpoint 4.6)`);
      }
    });
    d.http.routes.forEach((r, i) => {
      if (r.acceptsOnBehalfOf !== undefined && d.service.name !== 'permissions') {
        errors.push(
          `${file.path}/http/routes/${i}: service "${d.service.name}" route ${r.method} ${r.path} sets acceptsOnBehalfOf; only permissions may (design-checkpoint 4.6)`,
        );
      }
    });
    out.push(d);
  }
  const seen = new Set<string>();
  for (const d of out) {
    if (seen.has(d.service.name)) errors.push(`duplicate service name "${d.service.name}"`);
    seen.add(d.service.name);
  }
  if (errors.length > 0) throw new DeclarationsError(errors);
  return out.sort((a, b) => (a.service.name < b.service.name ? -1 : a.service.name > b.service.name ? 1 : 0));
}

/** Reads contracts/<dir>/declarations.json for every directory that has one. */
export function readDeclarationFiles(root: string): DeclarationsFile[] {
  const dir = join(root, 'contracts');
  if (!existsSync(dir)) return [];
  const files: DeclarationsFile[] = [];
  for (const name of readdirSync(dir).sort()) {
    const rel = `contracts/${name}/declarations.json`;
    if (existsSync(join(root, rel))) files.push({ path: rel, text: readFileSync(join(root, rel), 'utf8') });
  }
  return files;
}

/** The routes Kong serves: internal auth, callable by a person; never the health routes, or a service in OFF_GATEWAY. */
export function servedRoutes(d: Declarations): Route[] {
  if (OFF_GATEWAY.has(d.service.name)) return [];
  return d.http.routes
    .filter((r) => r.path !== '/livez' && r.path !== '/readyz')
    .filter((r) => r.auth === 'internal' && (r.callers === 'person' || r.callers === 'both'))
    .sort((a, b) => (a.path + a.method < b.path + b.method ? -1 : a.path + a.method > b.path + b.method ? 1 : 0));
}

export function routeKey(r: Route): string {
  return `${r.method} ${r.path}`;
}
