// JiT (plan 3.2): a grant that fails takes the mark and the event with it, so the next try still makes the first admin;
// after that a start changes nothing, whoever is named, even with Keycloak down.
// The chassis and the service's database are stubbed, so it needs no install and no Postgres.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const subject = pathToFileURL(join(root, 'services/people/src/first-admin.ts')).href;
const STUBS = {
  '@outer-pale/chassis-db': 'export const SYSTEM_CONTEXT = Symbol("system");',
  './db.ts': 'export const organisations = { type: "organisation" };',
  './events/organisation.ts': 'export const organisationChanged = { type: "people.organisation.changed.v1" };',
};
registerHooks({
  resolve: (spec, ctx, next) =>
    ctx.parentURL === subject && Object.hasOwn(STUBS, spec) ? { url: `stub:${spec}`, format: 'module', shortCircuit: true } : next(spec, ctx),
  load: (url, ctx, next) =>
    url.startsWith('stub:') ? { format: 'module', source: STUBS[url.slice(5)], shortCircuit: true } : next(url, ctx),
});

/** A database with one row per tenant. What a transaction does is kept only if it ends without an error. */
function fakeDb(tenants) {
  const db = {
    rows: new Map(tenants.map((id) => [id, { id, version: '1', first_admin_made: false }])),
    events: [],
    grants: [],
    failGrant: undefined,
    async tx(ctx, run) {
      const { tenant } = ctx.caller;
      let row = { ...db.rows.get(tenant) };
      const events = [];
      const grants = [];
      const query = new Proxy({}, {
        get: (_, name) => (name === 'then' ? undefined : String(name).startsWith('execute') ? async () => ({ ...row }) : () => query),
      });
      const result = await run({
        selectFrom: () => query,
        change: async (_aggregate, id, version, patch) => {
          assert.equal(id, tenant);
          assert.equal(version, Number(row.version), 'the change names a stale version');
          row = { ...row, ...(await patch({ ...row })), version: String(version + 1) };
          return { id, version: version + 1 };
        },
        publish: async (_changed, type, payload) => void events.push({ tenant, type, payload }),
        grant: async (_changed, grant) => {
          if (db.failGrant) throw db.failGrant;
          grants.push({ tenant, ...grant });
        },
      });
      db.rows.set(tenant, row);
      db.events.push(...events);
      db.grants.push(...grants);
      return result;
    },
  };
  return db;
}
const logger = { info() {}, warn() {}, error() {} };

test('jit-first-admin-atomic: no mark without the grant, and nothing more once it is made', async () => {
  const { makeFirstAdmin } = await import(subject);
  const db = fakeDb(['a']);
  let keycloak = { memberNamed: async () => ({ id: 'person-1', username: 'ada', enabled: true }) };
  const start = (name) => makeFirstAdmin({ db, keycloak, logger }, ['a'], name);

  db.failGrant = new Error('the grant is refused');
  await assert.rejects(start('ada'), /the grant is refused/);
  assert.equal(db.rows.get('a').first_admin_made, false, 'marked as made with no admin: nobody could ever become one');
  assert.deepEqual(db.events, []);

  db.failGrant = undefined;
  await start('ada');
  const made = () => {
    assert.deepEqual(db.rows.get('a'), { id: 'a', version: '2', first_admin_made: true, admins: ['person-1'] });
    assert.deepEqual(db.events, [{ tenant: 'a', type: 'people.organisation.changed.v1', payload: { id: 'a', version: 2 } }]);
    assert.deepEqual(db.grants, [{ tenant: 'a', relation: 'admin', user: 'user:person-1' }]);
  };
  made();

  keycloak = { memberNamed: async () => { throw new Error('Keycloak is down'); } };
  await start('ada');
  keycloak = { memberNamed: async () => ({ id: 'person-2', username: 'eve', enabled: true }) };
  await start('eve');
  made();
});
