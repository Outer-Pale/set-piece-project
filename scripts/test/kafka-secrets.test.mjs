import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { kafkaSecrets } from '../kafka-secrets.mjs';

function fixture(decls) {
  const root = mkdtempSync(join(tmpdir(), 'kafkasecrets-'));
  for (const d of decls) {
    mkdirSync(join(root, 'contracts', d.service.name), { recursive: true });
    writeFileSync(join(root, 'contracts', d.service.name, 'declarations.json'), JSON.stringify(d));
  }
  return { root, secrets: join(root, 'secrets') };
}
const sub = [{ subscriber: 'sample.example', topic: 'ev.sample.example', mode: 'inTransaction', types: [] }];
const sample = { service: { name: 'sample' }, events: { subscriptions: sub } };
const peer = { service: { name: 'sample-peer' }, events: { subscriptions: [] } };
const edge = { service: { name: 'edge-auth' } };

test('a subscribing service gets svc-sample: 32 characters, no newline, mode 0444', () => {
  const { root, secrets } = fixture([sample]);
  try {
    assert.deepEqual(kafkaSecrets({ secrets, root }), ['svc-sample']);
    assert.deepEqual(readdirSync(secrets), ['svc-sample']);
    const text = readFileSync(join(secrets, 'svc-sample'), 'utf8');
    assert.match(text, /^[A-Za-z0-9]{32}$/);
    assert.equal(statSync(join(secrets, 'svc-sample')).mode & 0o777, 0o444);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a re-run keeps the file: same content and mtime', () => {
  const { root, secrets } = fixture([sample]);
  try {
    kafkaSecrets({ secrets, root });
    const file = join(secrets, 'svc-sample');
    const old = new Date(2020, 0, 1);
    utimesSync(file, old, old);
    const before = readFileSync(file, 'utf8');
    assert.deepEqual(kafkaSecrets({ secrets, root }), []);
    assert.equal(readFileSync(file, 'utf8'), before);
    assert.equal(statSync(file).mtimeMs, old.getTime());
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a service without subscriptions, without events, or with neither gets nothing', () => {
  const { root, secrets } = fixture([peer, edge]);
  try {
    assert.deepEqual(kafkaSecrets({ secrets, root }), []);
    assert.deepEqual(readdirSync(secrets), []);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('the CLI prints names only, never a password', () => {
  const { root, secrets } = fixture([sample]);
  try {
    const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'kafka-secrets.mjs'), '--secrets', secrets, '--root', root], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'wrote svc-sample\n');
    assert.ok(!r.stdout.includes(readFileSync(join(secrets, 'svc-sample'), 'utf8')));
    assert.equal(r.stderr, '');
  } finally {
    rmSync(root, { recursive: true });
  }
});
