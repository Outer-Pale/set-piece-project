import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { emitJson } from './emit.ts';
import { buildClients } from './clients.ts';
import { buildCompose } from './compose.ts';
import { buildConnector } from './connect.ts';
import { buildCoolify, readEnvPins, COOLIFY_FILE, COOLIFY_IMAGES_FILE, INIT_PIN_FILE } from './coolify.ts';
import { buildFga, moduleTypes, FGA_MOD_FILE, FGA_MODEL_FILE } from './fga.ts';
import { buildKafkaInit, eventServices } from './kafka-init.ts';
import { loadDeclarations, readDeclarationFiles, type DeclarationsFile } from './inputs.ts';
import { buildKong, KONG_ACCESS_LOG } from './kong.ts';
import { buildPlatformIndex, PLATFORM_INDEX_FILE } from './platform-index.ts';
import { DEFAULT_MAX_CONNECTIONS } from './platform-services.ts';
import { buildHba, buildInitSql, checkPoolSum } from './pg.ts';
import { buildRealm, buildTestRealm } from './realm.ts';
import { buildServicesTxt } from './services-txt.ts';
import { loadTenants } from './tenants.ts';

/** `baseYaml` is compose.base.yaml; without it, platform/services.txt is not generated. */
export type Inputs = {
  tenantsYaml: string;
  declarations?: DeclarationsFile[];
  maxConnections?: number;
  /** Reads a repository-relative file (the fga base module and each service's model module). */
  readFile?: (path: string) => string;
  baseYaml?: string;
  /** The IMAGE_ defaults for compose.coolify.yaml; without them (or baseYaml), it is not generated. */
  coolifyPins?: Record<string, string>;
};

/** Pure: inputs in, a map of repository-relative path to file content out. */
export function generate(inputs: Inputs): Map<string, string> {
  const tenants = loadTenants(inputs.tenantsYaml);
  const files = new Map<string, string>();
  files.set('keycloak/realm.json', emitJson(buildRealm(tenants)));
  files.set('keycloak/realm.test.json', emitJson(buildTestRealm(tenants)));
  const declarations = loadDeclarations(inputs.declarations ?? []);
  checkPoolSum(declarations, inputs.maxConnections ?? DEFAULT_MAX_CONNECTIONS);
  files.set('kong/kong.yaml', buildKong(declarations));
  files.set('kong/access-log.conf', KONG_ACCESS_LOG);
  files.set('edge-auth/clients.json', buildClients(declarations));
  const readModule = inputs.readFile ?? ((): string => { throw new Error('no readFile given'); });
  const fga = buildFga(declarations, readModule);
  if (fga !== undefined) {
    files.set(FGA_MOD_FILE, fga.mod);
    files.set(FGA_MODEL_FILE, fga.modelJson);
    for (const [path, contents] of fga.modules) files.set(path, contents);
  }
  const readFile = (path: string): string => {
    if (path === 'deploy/tenants.yaml') return inputs.tenantsYaml;
    const text = files.get(path);
    if (text === undefined) throw new Error(`compose hash input ${path} is not a known file`);
    return text;
  };
  files.set(PLATFORM_INDEX_FILE, buildPlatformIndex(declarations, tenants, fga === undefined ? {} : moduleTypes(declarations, readModule)));
  files.set('pg/init.sql', buildInitSql(declarations));
  files.set('pg/hba.d/services.conf', buildHba(declarations));
  for (const d of declarations) {
    if (d.events !== undefined) files.set(`connect/${d.service.name}.json`, emitJson(buildConnector(d)));
  }
  if (eventServices(declarations).length > 0) files.set('kafka/init.sh', buildKafkaInit(declarations));
  files.set('compose.services.yaml', buildCompose(declarations, readFile));
  if (inputs.baseYaml !== undefined) files.set('platform/services.txt', buildServicesTxt(inputs.baseYaml, files.get('compose.services.yaml')!));
  if (inputs.baseYaml !== undefined && inputs.coolifyPins !== undefined) {
    files.set(COOLIFY_FILE, buildCoolify(inputs.baseYaml, files.get('compose.services.yaml')!, inputs.coolifyPins));
  }
  return files;
}

/** `-c max_connections=<n>` on the `postgres` service's command in compose.base.yaml, when there is one. */
export function readMaxConnections(root: string): number | undefined {
  const path = join(root, 'compose.base.yaml');
  if (!existsSync(path)) return undefined;
  const command = (parse(readFileSync(path, 'utf8')) as { services?: { postgres?: { command?: unknown } } } | null)
    ?.services?.postgres?.command;
  const words = Array.isArray(command) ? command.map(String) : typeof command === 'string' ? command.split(/\s+/) : [];
  for (const w of words) {
    const m = /^(?:-c\s*)?max_connections=(\d+)$/.exec(w);
    if (m) return Number(m[1]);
  }
  return undefined;
}

export function readInputs(root: string): Inputs {
  return {
    tenantsYaml: readFileSync(join(root, 'deploy/tenants.yaml'), 'utf8'),
    declarations: readDeclarationFiles(root),
    maxConnections: readMaxConnections(root),
    readFile: (path) => readFileSync(join(root, path), 'utf8'),
    baseYaml: existsSync(join(root, 'compose.base.yaml')) ? readFileSync(join(root, 'compose.base.yaml'), 'utf8') : undefined,
    coolifyPins: existsSync(join(root, COOLIFY_IMAGES_FILE))
      ? { ...readEnvPins(readFileSync(join(root, INIT_PIN_FILE), 'utf8')), ...readEnvPins(readFileSync(join(root, COOLIFY_IMAGES_FILE), 'utf8')) }
      : undefined,
  };
}

function writeAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  // A generated shell script (kafka/init.sh) is committed 100755, like every script the stack runs (spike X-exec).
  writeFileSync(tmp, content, { mode: path.endsWith('.sh') ? 0o755 : 0o644 });
  renameSync(tmp, path);
}

/** Returns the process exit code. */
export function run(root: string, args: string[], log: (line: string) => void = console.log): number {
  const files = generate(readInputs(root));
  if (args.includes('--check')) {
    const bad: string[] = [];
    for (const [rel, content] of files) {
      const abs = join(root, rel);
      if (!existsSync(abs)) bad.push(`${rel} (missing)`);
      else if (readFileSync(abs, 'utf8') !== content) bad.push(`${rel} (differs)`);
    }
    if (bad.length > 0) {
      log(`Generated files are stale. Run \`pnpm platform:generate\` and commit:\n- ${bad.join('\n- ')}`);
      return 1;
    }
    log(`Generated files are current (${files.size}).`);
    return 0;
  }
  for (const [rel, content] of files) writeAtomic(join(root, rel), content);
  log(`Wrote ${files.size} generated file(s).`);
  return 0;
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '../..');
  try {
    process.exitCode = run(root, process.argv.slice(2));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
