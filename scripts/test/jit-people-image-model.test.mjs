// JiT (plan 3.1): people reads the platform's base module from a different place in its image than in the repository, and
// every other test runs in the repository. This lays the service out as its Dockerfile does and imports src/authz.ts
// there: it must find the base module, and every relation it declares must be in the base or its own module, or start-up
// (and people-migrate, which imports the same file) stops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const service = join(root, 'services/people');
const seen = [];
globalThis.jitPeopleAuthzOptions = seen;
const STUBS = {
  '@outer-pale/chassis-authz':
    'export const OPENFGA_KEY_SECRET = "openfga-key", authz = (options) => { globalThis.jitPeopleAuthzOptions.push(options); return { declaration: {}, eventsOptions: {} }; };',
  '@outer-pale/chassis-core': 'export const serviceTokens = () => ({});',
};
registerHooks({
  resolve: (spec, ctx, next) => (Object.hasOwn(STUBS, spec) ? { url: `stub:${spec}`, format: 'module', shortCircuit: true } : next(spec, ctx)),
  load: (url, ctx, next) =>
    url.startsWith('stub:') ? { format: 'module', source: STUBS[url.slice(5)], shortCircuit: true } : next(url, ctx),
});

/** `type#relation` for each relation an .fga module defines. */
function defined(source) {
  const found = new Set();
  let type;
  for (const line of source.split('\n')) {
    type = /^\s*(?:extend\s+)?type\s+(\S+)/.exec(line)?.[1] ?? type;
    const relation = /^\s*define\s+([\w-]+)\s*:/.exec(line)?.[1];
    if (relation) found.add(`${type}#${relation}`);
  }
  return found;
}

test('jit-people-image-model: in the image’s layout people finds the base module and every relation it declares', async () => {
  // Real path: serviceDir comes from the module's own URL, which Node resolves through links.
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'jit-people-image-')));
  try {
    const app = join(tmp, 'app');
    // `pnpm deploy` puts the service's own files at /app; the Dockerfile adds others from the repository.
    for (const part of ['src', 'package.json']) cpSync(join(service, part), join(app, part), { recursive: true });
    for (const [, from, to] of readFileSync(join(service, 'Dockerfile'), 'utf8').matchAll(/^COPY --from=build \/repo\/(\S+) \/app\/(\S+)$/gm)) {
      mkdirSync(dirname(join(app, to)), { recursive: true });
      cpSync(join(root, from), join(app, to), { recursive: true });
    }

    await import(pathToFileURL(join(app, 'src/authz.ts')).href);
    assert.equal(seen.length, 1, 'src/authz.ts made no registration at import');
    const [options] = seen;
    assert.equal(options.baseSource, readFileSync(join(root, 'fga/base.fga'), 'utf8'), 'not the platform’s base module');
    assert.equal(options.types?.organisation, 'tenant', 'a grant on an organisation is not on tenant:<id>');

    const own = defined(readFileSync(join(options.serviceDir, options.model), 'utf8'));
    const all = new Set([...own, ...defined(options.baseSource)]);
    const declared = options.relations.map((r) => `${r.type}#${r.relation}`);
    assert.ok(declared.includes('tenant#admin'), 'people does not declare tenant#admin, so it cannot grant it');
    for (const r of declared) assert.ok(all.has(r), `${r} is declared, but neither module defines it`);
    for (const r of own) assert.ok(declared.includes(r), `${r} is in people's module, but not declared`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
