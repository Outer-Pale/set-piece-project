// JiT (plan 3.1): the real services/people/src/main.ts, with everything it imports stubbed. It listens while the first
// recording of organisations is still under way, a failed recording is tried again a minute later, as often as it
// fails, and once one succeeds nothing more runs. Timers are the test's own, so it takes no time.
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
const stubs = (globalThis.jitPeopleStubs = {});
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
      ? { format: 'module', shortCircuit: true, source: names(url.slice(5)).map((n) => `export const ${n} = globalThis.jitPeopleStubs.get(${JSON.stringify(n)});`).join('\n') }
      : next(url, ctx),
});
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done));
};

test('jit-people-record-retry: people listens meanwhile, tries again each minute after a failure, and stops after a success', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const database = { name: 'the open database' };
  const attempts = [];
  let listening = 0;
  const given = {
    defineService: () => ({
      start: async () => ({ config: anything, logger: anything, lifecycle: anything, platformIndex: () => ({ tenants: ['a', 'b'], senders: {}, ownedTypes: {} }) }),
    }),
    http: async () => ({ listen: async () => void listening++ }),
    openDb: () => database,
    recordOrganisations: (db, tenants) =>
      new Promise((resolve, reject) => {
        attempts.push({ db, tenants: [...tenants], resolve, reject });
      }),
  };
  stubs.get = (name) => given[name] ?? anything;

  await import(subject);
  await settle();
  assert.equal(listening, 1, 'people does not listen while organisations are being recorded');
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].db, database);
  assert.deepEqual(attempts[0].tenants, ['a', 'b']);

  for (let n = 1; n <= 3; n++) {
    attempts[n - 1].reject(new Error('the database is down'));
    await settle();
    assert.equal(attempts.length, n, 'tried again at once');
    t.mock.timers.tick(60_000);
    await settle();
    assert.equal(attempts.length, n + 1, `no try a minute after failure ${n}`);
    assert.deepEqual(attempts[n].tenants, ['a', 'b']);
  }

  attempts[3].resolve(2);
  await settle();
  t.mock.timers.tick(600_000);
  await settle();
  assert.equal(attempts.length, 4, 'recording goes on after it succeeded');
  assert.equal(listening, 1);
});
