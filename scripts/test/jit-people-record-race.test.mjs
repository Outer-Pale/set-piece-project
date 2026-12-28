// JiT (plan 3.1): recordOrganisations with one tenant lost to another container's race, one already recorded and two new:
// the race costs only that tenant, and any other database error reaches the caller, whose retry depends on it.
// The chassis and the service's database are stubbed, so it needs no install and no Postgres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const subject = pathToFileURL(join(root, 'services/people/src/organisations.ts')).href;
const STUBS = {
  '@outer-pale/chassis-db': 'export const SYSTEM_CONTEXT = Symbol("system");',
  './db.ts': 'export const organisations = { type: "organisation" };',
  './events/organisation.ts': 'export const organisationCreated = { type: "people.organisation.created.v1" };',
};
registerHooks({
  resolve: (spec, ctx, next) =>
    ctx.parentURL === subject && Object.hasOwn(STUBS, spec) ? { url: `stub:${spec}`, format: 'module', shortCircuit: true } : next(spec, ctx),
  load: (url, ctx, next) =>
    url.startsWith('stub:') ? { format: 'module', source: STUBS[url.slice(5)], shortCircuit: true } : next(url, ctx),
});

/** A database holding `rows`; a transaction of a tenant in `fails` ends with that error, as a commit or insert would. */
function fakeDb(rows, fails) {
  const published = [];
  return {
    rows,
    published,
    async tx(ctx, run) {
      const tenant = ctx.caller.tenant;
      const pending = { rows: [], events: [] };
      const query = new Proxy({}, {
        get: (_, name) => (name === 'then' ? undefined : String(name).startsWith('execute') ? async () => (rows.has(tenant) ? { id: tenant } : undefined) : () => query),
      });
      const result = await run({
        selectFrom: () => query,
        create: async (_aggregate, values) => {
          if (fails[tenant]) throw fails[tenant];
          pending.rows.push(values.id);
          return { id: values.id, version: 1 };
        },
        publish: async (created, type, payload) => void pending.events.push({ tenant, type, payload }),
      });
      for (const id of pending.rows) rows.add(id);
      published.push(...pending.events);
      return result;
    },
  };
}
const pgError = (code) => Object.assign(new Error(`postgres ${code}`), { code });

test('jit-people-record-race: a lost race skips one tenant only, and other errors are not swallowed', async () => {
  const { recordOrganisations } = await import(subject);

  const db = fakeDb(new Set(['known']), { raced: pgError('23505') });
  assert.equal(await recordOrganisations(db, ['new-1', 'raced', 'known', 'new-2']), 2);
  assert.deepEqual([...db.rows].sort(), ['known', 'new-1', 'new-2']);
  assert.deepEqual(
    db.published,
    ['new-1', 'new-2'].map((id) => ({ tenant: id, type: 'people.organisation.created.v1', payload: { id, version: 1 } })),
  );

  // The database is down: main.ts tries again only if this rejects.
  await assert.rejects(recordOrganisations(fakeDb(new Set(), { a: pgError('57P01') }), ['a']), { code: '57P01' });
});
