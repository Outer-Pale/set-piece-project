// JiT (OUT-198): an earlier fga-init run that created the "setpiece" store and then died before the model write leaves a
// store with no model. The next run must reuse that store (never a second, D-30), write the model once and name both ids in
// fga.env; it must not fail on the empty model list or create another store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub } from './stub-openfga.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..', '..', '..');
const script = join(here, '..', 'fga-init.sh');
const fakeFga = join(here, 'fake-fga.mjs');
const KEY = 'JIT_KEY_fedcba9876543210';
const MODEL = {
  schema_version: '1.1',
  type_definitions: [{ type: 'user' }, { type: 'example', relations: { owner: { this: {} } } }],
};

test('fga-init: a store left with no model is reused, the model is written once, and fga.env names both ids', async () => {
  const stub = await startStub({ key: KEY, stores: [{ id: '01LEFTOVER', name: 'setpiece' }] });
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'jit-fgainit-')));
  try {
    for (const d of ['bin', 'tmp', 'generated']) mkdirSync(join(dir, d));
    writeFileSync(join(dir, 'bin', 'fga'), `#!/bin/sh\nexec node ${fakeFga} "$@"\n`);
    chmodSync(join(dir, 'bin', 'fga'), 0o755);
    writeFileSync(join(dir, 'key'), KEY);
    writeFileSync(join(dir, 'fga.mod'), 'module setpiece\n');
    writeFileSync(join(dir, 'model.json'), JSON.stringify(MODEL));
    writeFileSync(join(dir, 'fga.log'), '');
    const env = {
      ...process.env,
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      TMPDIR: join(dir, 'tmp'),
      FGA_API_URL: stub.url,
      FGA_KEY_FILE: join(dir, 'key'),
      FGA_MOD: join(dir, 'fga.mod'),
      FGA_MODEL_JSON: join(dir, 'model.json'),
      FGA_ENV_OUT: join(dir, 'generated', 'fga.env'),
      FAKE_FGA_LOG: join(dir, 'fga.log'),
      FAKE_FGA_MODEL_FILE: join(dir, 'model.json'),
    };
    const r = await new Promise((res) => {
      const child = spawn('bash', [script], { cwd: repoRoot, env });
      let out = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      child.on('close', (code) => res({ code, out }));
    });
    assert.equal(r.code, 0, r.out);
    assert.equal(stub.seen.storeCreates, 0, r.out);
    assert.equal(stub.stores.length, 1);
    assert.equal(stub.seen.modelWrites, 1, r.out);
    assert.equal(readFileSync(join(dir, 'generated', 'fga.env'), 'utf8'), 'AUTHZ__STORE_ID=01LEFTOVER\nAUTHZ__MODEL_ID=01MODEL1\n');
  } finally {
    await stub.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
