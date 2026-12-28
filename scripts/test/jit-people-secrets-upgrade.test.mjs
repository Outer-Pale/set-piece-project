// JiT (plan 3.1): a host that already runs the platform has a secrets/ folder from when people had no database. The
// secret scripts must add every file the Compose files now mount for people, and leave every other file as it is: a new
// password for a running service would lock it out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('jit-people-secrets-upgrade: an existing secrets folder gains people’s files and keeps every other one', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'jit-people-secrets-'));
  try {
    const secrets = join(tmp, 'secrets');
    const run = (from) => {
      for (const script of ['db-secrets.mjs', 'kafka-secrets.mjs', 'service-secrets.mjs']) {
        const r = spawnSync(process.execPath, [join(root, 'scripts', script), '--secrets', secrets, '--root', from], { encoding: 'utf8' });
        assert.equal(r.status, 0, `${script}: ${r.stderr}`);
      }
      return new Map(readdirSync(secrets).map((name) => [name, readFileSync(join(secrets, name), 'utf8')]));
    };

    // The platform as it was: people with no database, no events and no calls.
    const old = join(tmp, 'before');
    for (const service of readdirSync(join(root, 'contracts'))) {
      const file = join('contracts', service, 'declarations.json');
      if (!existsSync(join(root, file))) continue;
      const declarations = JSON.parse(read(file));
      if (service === 'people') {
        for (const key of ['database', 'events', 'authz']) delete declarations[key];
        declarations.calls = [];
      }
      mkdirSync(join(old, 'contracts', service), { recursive: true });
      writeFileSync(join(old, file), JSON.stringify(declarations));
    }
    const before = run(old);
    assert.ok(before.size > 0);
    assert.deepEqual([...before.keys()].filter((name) => name.includes('people')), []);

    const after = run(root);
    for (const [name, value] of before) assert.equal(after.get(name), value, `${name} changed`);

    for (const file of ['compose.services.yaml', 'compose.coolify.yaml']) {
      // The Keycloak login is older than this change, and scripts/secrets-init writes it.
      const mounted = [...read(file).matchAll(/^ {4}file: \.\/secrets\/(\S*people\S*)$/gm)].map((m) => m[1]).filter((name) => !name.startsWith('keycloak_'));
      assert.ok(mounted.includes('people_app') && mounted.includes('client-people'), `${file} gives people no database password or client secret`);
      for (const name of mounted) assert.ok(after.get(name), `${file} mounts secrets/${name}, which no script writes`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
