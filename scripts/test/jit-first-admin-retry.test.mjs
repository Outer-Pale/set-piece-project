// JiT (plan 3.2): the real services/people/src/main.ts, with everything it imports stubbed. The first admin is looked for
// only once the organisations are recorded, with the name from FIRST_ADMIN; people serves requests meanwhile; a failure, as
// when Keycloak starts after people, is tried again each minute; and nothing more runs after a success. Timers are the
// test's own, so it takes no time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const path = join(root, 'services/people/src/main.ts');
const subject = pathToFileURL(path).href;

/** Stands for anything main.ts only passes on: every property and every call gives another. It is not a promise. */
const anything = new Proxy(() => {}, {
  get: (_, name) => (name === 'then' ? undefined : name === Symbol.toPrimitive ? () => 'stub' : anything),
  apply: () => anything,
});
const stubs = (globalThis.jitFirstAdminStubs = {});
/** What main.ts imports by name from `spec`. */
function names(spec) {
  const found = [];
  for (const [, list, from] of readFileSync(path, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    if (from === spec) found.push(...list.split(',').map((n) => n.trim()).filter((n) => n !== '' && !n.startsWith('type ')).map((n) => n.split(/\s+as\s+/)[0]));
  }
  return found;
}
registerHooks({
  resolve: (spec, ctx, next) =>
    ctx.parentURL === subject && !spec.startsWith('node:') ? { url: `stub:${spec}`, format: 'module', shortCircuit: true } : next(spec, ctx),
  load: (url, ctx, next) =>
    url.startsWith('stub:')
      ? { format: 'module', shortCircuit: true, source: names(url.slice(5)).map((n) => `export const ${n} = globalThis.jitFirstAdminStubs.get(${JSON.stringify(n)});`).join('\n') }
      : next(url, ctx),
});
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done));
};

test('jit-first-admin-retry: the first admin comes after the organisations, and is tried each minute until it works', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const settings = new Proxy({ firstAdmin: 'ada' }, { get: (own, name) => (Object.hasOwn(own, name) ? own[name] : anything) });
  let listening = 0;
  let recorded;
  const tries = [];
  const given = {
    defineService: () => ({
      start: async () => ({ config: { settings, secret: () => 'secret' }, logger: anything, lifecycle: anything, platformIndex: () => ({ tenants: ['a', 'b'], senders: {}, ownedTypes: {} }) }),
    }),
    http: async () => ({ listen: async () => void listening++ }),
    // The first call waits for the test; later ones find every organisation recorded.
    recordOrganisations: () => (recorded === undefined ? new Promise((done) => (recorded = done)) : Promise.resolve(0)),
    makeFirstAdmin: (_deps, tenants, name) => new Promise((resolve, reject) => void tries.push({ tenants: [...tenants], name, resolve, reject })),
  };
  stubs.get = (name) => given[name] ?? anything;

  await import(subject);
  await settle();
  assert.equal(listening, 1);
  assert.equal(tries.length, 0, 'looked for the first admin before the organisations have rows');
  recorded(2);
  await settle();

  for (let n = 1; n <= 3; n++) {
    assert.equal(tries.length, n, `try ${n} did not happen`);
    assert.deepEqual([tries[n - 1].tenants, tries[n - 1].name], [['a', 'b'], 'ada']);
    if (n === 3) break;
    tries[n - 1].reject(new Error('Keycloak is not up yet'));
    await settle();
    assert.equal(tries.length, n, 'tried again at once');
    t.mock.timers.tick(60_000);
    await settle();
  }

  tries[2].resolve();
  await settle();
  t.mock.timers.tick(600_000);
  await settle();
  assert.equal(tries.length, 3, 'goes on after it succeeded');
  assert.equal(listening, 1);
});
