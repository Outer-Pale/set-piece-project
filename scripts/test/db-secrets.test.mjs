import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { dbSecrets } from '../db-secrets.mjs';
import { scramKeys } from '../scram.mjs';

function fixture(decls) {
  const root = mkdtempSync(join(tmpdir(), 'dbsecrets-'));
  for (const d of decls) {
    mkdirSync(join(root, 'contracts', d.service.name), { recursive: true });
    writeFileSync(join(root, 'contracts', d.service.name, 'declarations.json'), JSON.stringify(d));
  }
  return { root, secrets: join(root, 'secrets') };
}
const sample = { service: { name: 'sample' }, database: { poolMax: 10 } };

test('sample gets six newline-free 0444 files', () => {
  const { root, secrets } = fixture([sample]);
  try {
    dbSecrets({ secrets, root });
    const names = ['owner', 'app', 'cdc'].flatMap((r) => [`sample_${r}`, `sample_${r}.scram`]).sort();
    assert.deepEqual(readdirSync(secrets).sort(), names);
    for (const n of names) {
      assert.ok(!readFileSync(join(secrets, n), 'utf8').includes('\n'), n);
      assert.equal(statSync(join(secrets, n)).mode & 0o777, 0o444, n);
    }
    assert.match(readFileSync(join(secrets, 'sample_app'), 'utf8'), /^[A-Za-z0-9]{32}$/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a second run leaves every file unchanged', () => {
  const { root, secrets } = fixture([sample]);
  try {
    dbSecrets({ secrets, root });
    const old = new Date(2020, 0, 1);
    const before = {};
    for (const n of readdirSync(secrets)) {
      utimesSync(join(secrets, n), old, old);
      before[n] = readFileSync(join(secrets, n), 'utf8');
    }
    assert.deepEqual(dbSecrets({ secrets, root }), []);
    for (const n of readdirSync(secrets)) {
      assert.equal(readFileSync(join(secrets, n), 'utf8'), before[n]);
      assert.equal(statSync(join(secrets, n)).mtimeMs, old.getTime());
    }
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a service without a database gets no files', () => {
  const { root, secrets } = fixture([{ service: { name: 'edge-auth' } }]);
  try {
    dbSecrets({ secrets, root });
    assert.deepEqual(readdirSync(secrets), []);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('sample-peer yields underscored names', () => {
  const { root, secrets } = fixture([{ service: { name: 'sample-peer' }, database: { poolMax: 5 } }]);
  try {
    dbSecrets({ secrets, root });
    const names = readdirSync(secrets);
    for (const r of ['owner', 'app', 'cdc']) {
      assert.ok(names.includes(`sample_peer_${r}`));
      assert.ok(names.includes(`sample_peer_${r}.scram`));
    }
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('a deleted verifier is recreated and verifies against the password', () => {
  const { root, secrets } = fixture([sample]);
  try {
    dbSecrets({ secrets, root });
    rmSync(join(secrets, 'sample_app.scram'));
    assert.deepEqual(dbSecrets({ secrets, root }), ['sample_app.scram']);
    const pw = readFileSync(join(secrets, 'sample_app'), 'utf8');
    const m = /^SCRAM-SHA-256\$(\d+):([^$]+)\$([^:]+):(.+)$/.exec(readFileSync(join(secrets, 'sample_app.scram'), 'utf8'));
    assert.ok(m);
    const k = scramKeys(pw, Buffer.from(m[2], 'base64'), Number(m[1]));
    assert.equal(k.storedKey.toString('base64'), m[3]);
    assert.equal(k.serverKey.toString('base64'), m[4]);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('missing --secrets exits non-zero with a usage line', () => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'db-secrets.mjs')], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /usage: node scripts\/db-secrets\.mjs --secrets/);
});

test('the CLI prints file names only, never a password', () => {
  const { root, secrets } = fixture([sample]);
  try {
    const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'db-secrets.mjs'), '--secrets', secrets, '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const pw = readFileSync(join(secrets, 'sample_app'), 'utf8');
    assert.ok(!r.stdout.includes(pw));
    assert.match(r.stdout, /wrote sample_app\.scram/);
  } finally {
    rmSync(root, { recursive: true });
  }
});
