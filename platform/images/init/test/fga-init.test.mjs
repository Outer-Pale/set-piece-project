import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub } from './stub-openfga.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', 'fga-init.sh');
const fakeFga = join(here, 'fake-fga.mjs');
const repoRoot = resolve(here, '..', '..', '..', '..');
const KEY = 'KEY_MARKER_0123456789abcdef';

const MODEL_A = {
  schema_version: '1.1',
  type_definitions: [
    { type: 'user' },
    { type: 'example', relations: { owner: { this: {} } } },
  ],
};
// Same content, other key and type order: must compare equal.
const MODEL_A_SHUFFLED = {
  type_definitions: [
    { relations: { owner: { this: {} } }, type: 'example' },
    { type: 'user' },
  ],
  schema_version: '1.1',
};
const MODEL_B = {
  schema_version: '1.1',
  type_definitions: [
    { type: 'user' },
    { type: 'example', relations: { owner: { this: {} }, viewer: { this: {} } } },
  ],
};

/** A scratch directory with the key, fga.mod, model.json, a fake fga on PATH and an output directory. */
function setup(model = MODEL_A) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'fgainit-')));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'fga'), `#!/bin/sh\nexec node ${fakeFga} "$@"\n`);
  chmodSync(join(bin, 'fga'), 0o755);
  const tmp = join(dir, 'tmp');
  mkdirSync(tmp);
  mkdirSync(join(dir, 'generated'));
  writeFileSync(join(dir, 'key'), KEY);
  writeFileSync(join(dir, 'fga.mod'), 'module setpiece\n');
  const files = {
    dir,
    bin,
    tmp,
    key: join(dir, 'key'),
    mod: join(dir, 'fga.mod'),
    modelJson: join(dir, 'model.json'),
    out: join(dir, 'generated', 'fga.env'),
    fakeModel: join(dir, 'fake-model.json'),
    log: join(dir, 'fga.log'),
  };
  writeModel(files, model);
  writeFileSync(files.log, '');
  return files;
}

function writeModel(files, model, fake = model) {
  writeFileSync(files.modelJson, JSON.stringify(model));
  writeFileSync(files.fakeModel, JSON.stringify(fake));
}

function run(stub, f, env = {}) {
  return new Promise((res) => {
    const child = spawn('bash', [script], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PATH: `${f.bin}:${process.env.PATH}`,
        TMPDIR: f.tmp,
        FGA_API_URL: stub.url,
        FGA_KEY_FILE: f.key,
        FGA_MOD: f.mod,
        FGA_MODEL_JSON: f.modelJson,
        FGA_ENV_OUT: f.out,
        FAKE_FGA_LOG: f.log,
        FAKE_FGA_MODEL_FILE: f.fakeModel,
        ...env,
      },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => res({ code, out }));
  });
}

const calls = (f) =>
  readFileSync(f.log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

async function withStub(opts, fn, model = MODEL_A) {
  const stub = await startStub({ key: KEY, ...opts });
  const f = setup(model);
  try {
    await fn(stub, f);
  } finally {
    await stub.close();
    rmSync(f.dir, { recursive: true, force: true });
  }
}

test('fga-init: creates the store, writes the model and fga.env', async () => {
  await withStub({}, async (stub, f) => {
    const r = await run(stub, f);
    assert.equal(r.code, 0, r.out);
    assert.equal(stub.seen.storeCreates, 1);
    assert.equal(stub.seen.modelWrites, 1);
    assert.equal(stub.stores.length, 1);
    assert.equal(stub.stores[0].name, 'setpiece');
    assert.equal(readFileSync(f.out, 'utf8'), 'AUTHZ__STORE_ID=01STORE1\nAUTHZ__MODEL_ID=01MODEL1\n');
  });
});
