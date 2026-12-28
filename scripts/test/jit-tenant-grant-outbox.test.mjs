// JiT (plan 3.1): the outbox path of a grant on the organisation, on the committed platform/index.json. permissions stores
// one from people about the envelope's own organisation. It refuses, with an audit record and nothing stored, one from
// people about another organisation and one from sample. The route's tests cover only the direct path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const href = (p) => pathToFileURL(join(root, p)).href;
const subject = href('services/permissions/src/subscriptions.ts');
const stored = [];
globalThis.jitTenantGrantStored = stored;
const STUBS = {
  '@outer-pale/chassis-authz': 'export const GRANT_COMMAND = "permissions.grant.v1", PERMISSIONS_SCHEMAS_DIR = "", REFUSAL_ACTION = "refusal";',
  '@outer-pale/chassis-events': 'export const messageContext = (envelope) => ({ caller: { tenant: envelope.tenantid } });',
  './apply.ts': 'export const applyDeps = () => ({}), applyStored = async () => ({}), validateBeforeStore = async () => {};',
  './db.ts': 'export const db = () => ({});',
  './store.ts': 'export const settleRevoke = async () => {}, storeRelationship = async (_db, _ctx, r) => void globalThis.jitTenantGrantStored.push(r);',
};
registerHooks({
  resolve: (spec, ctx, next) =>
    ctx.parentURL === subject && Object.hasOwn(STUBS, spec) ? { url: `stub:${spec}`, format: 'module', shortCircuit: true } : next(spec, ctx),
  load: (url, ctx, next) =>
    url.startsWith('stub:') ? { format: 'module', source: STUBS[url.slice(5)], shortCircuit: true } : next(url, ctx),
});

const A = '44444444-4444-4444-8444-444444444444';
const B = '77777777-7777-4777-8777-777777777777';

test('jit-tenant-grant-outbox: only people, and only for the message’s own organisation, makes an admin through the outbox', async () => {
  const { usePlatformIndex } = await import(href('services/permissions/src/ownership.ts'));
  const { handleGrant } = await import(subject);
  usePlatformIndex(JSON.parse(readFileSync(join(root, 'platform/index.json'), 'utf8')));

  /** Handles one grant command; returns what was stored and the audit committed with it. */
  const send = async (source, tenant) => {
    stored.length = 0;
    const commits = [];
    await handleGrant({
      message: { envelope: { source, tenantid: A }, data: { object: `tenant:${tenant}`, relation: 'admin', user: 'user:ada', version: 1 } },
      connection: {},
      commit: async (_connection, extra) => void commits.push(extra),
    });
    assert.equal(commits.length, 1, `${source} on ${tenant}: the record was not committed once`);
    return { stored: [...stored], audit: commits[0]?.audit };
  };

  const accepted = await send('people', A);
  assert.equal(accepted.audit, undefined, `people's grant was refused: ${JSON.stringify(accepted.audit)}`);
  assert.deepEqual(accepted.stored, [{ object: `tenant:${A}`, relation: 'admin', subject: 'user:ada', version: 1, op: 'grant' }]);

  for (const [source, tenant] of [['people', B], ['sample', A], ['sample-sink', A]]) {
    const refused = await send(source, tenant);
    assert.deepEqual(refused.stored, [], `${source} made an admin of ${tenant}`);
    assert.equal(refused.audit?.payload.object, `tenant:${tenant}`, `${source}'s refusal has no audit record`);
  }
});
