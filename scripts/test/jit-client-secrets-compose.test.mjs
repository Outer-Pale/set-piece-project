// JiT (OUT-198, D-28, D-30): the service-token and OpenFGA secrets are wired the same way in every committed file.
// For each service with a non-empty `calls`: edge-auth/clients.json lists its audiences; the generated Compose file defines
// the secret client-<svc> from ./secrets/client-<svc> (the name scripts/service-secrets.mjs writes), mounts it into the
// service at /run/secrets/chassis/client-secret, and into edge-auth under the directory edge-auth's config reads
// (clientSecretsDir) as <svc>, because edge-auth keys the secret by file name. No other service gets a client secret, and
// edge-auth holds no OpenFGA key. Every service that talks to OpenFGA (authz services and permissions) gets the key and
// the optional generated/fga.env that fga-init writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/** The text of each top-level service block of compose.services.yaml, and the top-level secrets block. */
function composeBlocks() {
  const lines = read('compose.services.yaml').split('\n');
  const services = new Map();
  let section = null;
  let current = null;
  let secretsBlock = '';
  for (const line of lines) {
    const top = /^([A-Za-z_][\w-]*):\s*$/.exec(line);
    if (top) {
      section = top[1];
      current = null;
      continue;
    }
    if (section === 'services') {
      const svc = /^ {2}([a-z0-9][a-z0-9-]*):\s*$/.exec(line);
      if (svc) {
        current = svc[1];
        services.set(current, '');
        continue;
      }
      if (current) services.set(current, `${services.get(current)}${line}\n`);
    } else if (section === 'secrets') {
      secretsBlock += `${line}\n`;
    }
  }
  return { services, secretsBlock };
}

const mounts = (block) =>
  [...block.matchAll(/-\s+source:\s*(\S+)\s*\n\s+target:\s*(\S+)/g)].map((m) => ({ source: m[1], target: m[2] }));

test('client-secrets-compose: client secrets, clients.json calls, the edge-auth secrets dir and the OpenFGA key agree', () => {
  const decls = readdirSync(join(root, 'contracts'))
    .map((d) => join('contracts', d, 'declarations.json'))
    .filter((p) => existsSync(join(root, p)))
    .map((p) => JSON.parse(read(p)));
  const callers = decls.filter((d) => (d.calls ?? []).length > 0).map((d) => d.service.name).sort();
  assert.ok(callers.includes('sample'), 'sample declares no calls');

  const clients = JSON.parse(read('edge-auth/clients.json'));
  for (const d of decls) {
    const want = [...new Set(d.calls ?? [])].sort();
    if (want.length === 0) assert.equal(Object.hasOwn(clients.calls ?? {}, d.service.name), false, `${d.service.name} has calls in clients.json`);
    else assert.deepEqual(clients.calls?.[d.service.name], want, `clients.json calls for ${d.service.name}`);
  }

  const cfg = read('services/edge-auth/src/config.ts');
  const dirMatch = /clientSecretsDir:\s*Type\.String\(\{\s*default:\s*"([^"]+)"/.exec(cfg);
  assert.ok(dirMatch, 'edge-auth config has no clientSecretsDir default');
  const secretsDir = dirMatch[1].replace(/\/$/, '');

  const { services, secretsBlock } = composeBlocks();
  const edge = mounts(services.get('edge-auth') ?? '');
  assert.ok(services.has('edge-auth'), 'compose.services.yaml has no edge-auth');

  for (const c of callers) {
    assert.match(secretsBlock, new RegExp(`^ {2}client-${c}:\\s*\\n\\s+file:\\s*\\./secrets/client-${c}\\s*$`, 'm'), `no top-level secret client-${c}`);
    const own = mounts(services.get(c) ?? '');
    assert.ok(
      own.some((m) => m.source === `client-${c}` && m.target === '/run/secrets/chassis/client-secret'),
      `${c} does not mount client-${c} at /run/secrets/chassis/client-secret: ${JSON.stringify(own)}`,
    );
    assert.ok(
      edge.some((m) => m.source === `client-${c}` && m.target === `${secretsDir}/${c}`),
      `edge-auth does not mount client-${c} at ${secretsDir}/${c}: ${JSON.stringify(edge)}`,
    );
  }

  // Least privilege: a client secret is mounted only into its own service and into edge-auth.
  for (const [name, block] of services) {
    if (name === 'edge-auth') continue;
    for (const m of mounts(block).filter((x) => x.source.startsWith('client-'))) {
      assert.equal(m.source, `client-${name}`, `${name} mounts another service's client secret ${m.source}`);
    }
  }
  assert.ok(!edge.some((m) => m.source === 'openfga-key'), 'edge-auth mounts the OpenFGA key');

  const openfgaUsers = decls.filter((d) => d.authz !== undefined || d.service.name === 'permissions').map((d) => d.service.name);
  assert.ok(openfgaUsers.includes('permissions') && openfgaUsers.includes('sample'));
  assert.match(secretsBlock, /^ {2}openfga-key:\s*\n\s+file:\s*\.\/secrets\/openfga_preshared_key\s*$/m);
  for (const s of openfgaUsers) {
    const block = services.get(s) ?? '';
    assert.ok(
      mounts(block).some((m) => m.source === 'openfga-key' && m.target === '/run/secrets/chassis/openfga-key'),
      `${s} does not mount openfga-key`,
    );
    assert.match(block, /env_file:\s*\n\s+- path: \.\/generated\/fga\.env\s*\n\s+required: false/, `${s} does not read generated/fga.env`);
    // OpenFGA is never a start dependency (Pitfall 8): checks fail closed at run time instead.
    assert.doesNotMatch(block, /^ {6}openfga:\s*$/m, `${s} waits for openfga to start`);
  }
});
