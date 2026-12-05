import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { serviceSecrets } from '../service-secrets.mjs';

function fixture(decls) {
  const root = mkdtempSync(join(tmpdir(), 'servicesecrets-'));
  for (const d of decls) {
    mkdirSync(join(root, 'contracts', d.service.name), { recursive: true });
    writeFileSync(join(root, 'contracts', d.service.name, 'declarations.json'), JSON.stringify(d));
  }
  return { root, secrets: join(root, 'secrets') };
}
const sample = { service: { name: 'sample' }, calls: ['permissions'] };
const peer = { service: { name: 'sample-peer' }, calls: [] };
const edge = { service: { name: 'edge-auth' } };

test('service-secrets-per-calls: a service that calls permissions gets one file client-sample', () => {
  const { root, secrets } = fixture([sample, peer, edge]);
  try {
    assert.deepEqual(serviceSecrets({ secrets, root }), ['client-sample']);
    assert.deepEqual(readdirSync(secrets), ['client-sample']);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('service-secrets-no-calls-none: services without calls get no file', () => {
  const { root, secrets } = fixture([peer, edge]);
  try {
    assert.deepEqual(serviceSecrets({ secrets, root }), []);
    assert.deepEqual(readdirSync(secrets), []);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('service-secrets-format: 32 alphanumeric characters, no trailing newline, mode 0444', () => {
  const { root, secrets } = fixture([sample]);
  try {
    serviceSecrets({ secrets, root });
    const file = join(secrets, 'client-sample');
    assert.match(readFileSync(file, 'utf8'), /^[A-Za-z0-9]{32}$/);
    assert.equal(statSync(file).mode & 0o777, 0o444);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('service-secrets-rerun-unchanged: a second run writes nothing and keeps the file byte-identical', () => {
  const { root, secrets } = fixture([sample]);
  try {
    serviceSecrets({ secrets, root });
    const file = join(secrets, 'client-sample');
    const old = new Date(2020, 0, 1);
    utimesSync(file, old, old);
    const before = readFileSync(file);
    assert.deepEqual(serviceSecrets({ secrets, root }), []);
    assert.deepEqual(readFileSync(file), before);
    assert.equal(statSync(file).mtimeMs, old.getTime());
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('the CLI prints names only, never a secret', () => {
  const { root, secrets } = fixture([sample]);
  try {
    const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'service-secrets.mjs'), '--secrets', secrets, '--root', root], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'wrote client-sample\n');
    assert.ok(!r.stdout.includes(readFileSync(join(secrets, 'client-sample'), 'utf8')));
  } finally {
    rmSync(root, { recursive: true });
  }
});
