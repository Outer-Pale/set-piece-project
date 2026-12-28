// JiT (plan 3.2): the real services/people/src/keycloak.ts finds the person whose username it is, whatever its case and
// characters, and never someone who only has it as an email or a first name. Keycloak's exact search finds those too.
// typebox is stubbed, and Keycloak is a function, so it needs no install.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const subject = pathToFileURL(join(root, 'services/people/src/keycloak.ts')).href;
const STUBS = {
  typebox: 'export default new Proxy({}, { get: () => () => ({}) });',
  'typebox/value': 'export const Value = { Check: () => true };',
};
registerHooks({
  resolve: (spec, ctx, next) =>
    ctx.parentURL === subject && Object.hasOwn(STUBS, spec) ? { url: `stub:${spec}`, format: 'module', shortCircuit: true } : next(spec, ctx),
  load: (url, ctx, next) =>
    url.startsWith('stub:') ? { format: 'module', source: STUBS[url.slice(5)], shortCircuit: true } : next(url, ctx),
});

const sam = { id: 'sam', username: 'sam', enabled: true };
const ops = { id: 'ops', username: 'sam+ops@example.test', enabled: true };
const members = [
  // More people called Sam than Keycloak gives by default (10), all before the one with the username.
  ...Array.from({ length: 12 }, (_, n) => ({ id: `other-${n}`, username: `other-${n}`, firstName: 'Sam', enabled: true })),
  { id: 'taker', username: 'taker', email: 'sam+ops@example.test', enabled: true },
  sam,
  ops,
];
/** Answers as Keycloak does: an exact search matches the whole of a username, email, first or last name, in any case. */
const outbound = {
  request: async (_target, { path }) => {
    const { pathname, searchParams } = new URL(path, 'http://keycloak');
    const search = searchParams.get('search')?.toLowerCase();
    const body = pathname.endsWith('/token')
      ? { access_token: 'token', expires_in: 300 }
      : pathname.endsWith('/organizations')
        ? [{ id: 'org' }]
        : members
            .filter((m) => search === undefined || [m.username, m.email, m.firstName].some((v) => (searchParams.get('exact') === 'true' ? v?.toLowerCase() === search : v?.toLowerCase().includes(search))))
            .slice(Number(searchParams.get('first') ?? 0))
            .slice(0, Number(searchParams.get('max') ?? 10));
    return { status: 200, headers: {}, body: Buffer.from(JSON.stringify(body)) };
  },
};

test('jit-first-admin-right-person: the username finds its owner only', async () => {
  const { createKeycloak } = await import(subject);
  const keycloak = createKeycloak({ outbound, secret: 'secret' });
  const named = async (name) => (await keycloak.memberNamed('tenant', name, Date.now() + 10_000))?.id;
  assert.equal(await named('Sam'), 'sam');
  assert.equal(await named('Sam+Ops@Example.test'), 'ops');
  members.splice(members.indexOf(ops), 1);
  assert.equal(await named('sam+ops@example.test'), undefined, 'someone with that email address would become the admin');
});
