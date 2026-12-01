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

test('fga-init-twice-same: a second run makes no store create, no model write, and the same fga.env', async () => {
  await withStub({}, async (stub, f) => {
    const first = await run(stub, f);
    assert.equal(first.code, 0, first.out);
    const env1 = readFileSync(f.out);
    // The model.json is written in another key order than the store holds it: still equal.
    writeModel(f, MODEL_A_SHUFFLED, MODEL_A);
    const second = await run(stub, f);
    assert.equal(second.code, 0, second.out);
    assert.equal(stub.seen.storeCreates, 1);
    assert.equal(stub.seen.modelWrites, 1);
    assert.equal(stub.stores.length, 1);
    assert.deepEqual(readFileSync(f.out), env1);
  });
});

test('fga-init-changed-model: a changed model.json writes once and fga.env names the new model id', async () => {
  await withStub({}, async (stub, f) => {
    assert.equal((await run(stub, f)).code, 0);
    writeModel(f, MODEL_B);
    const r = await run(stub, f);
    assert.equal(r.code, 0, r.out);
    assert.equal(stub.seen.modelWrites, 2);
    assert.equal(stub.seen.storeCreates, 1);
    assert.equal(readFileSync(f.out, 'utf8'), 'AUTHZ__STORE_ID=01STORE1\nAUTHZ__MODEL_ID=01MODEL2\n');
  });
});

test('fga-init-two-stores-refused: two stores named setpiece exit 3 and fga.env is not written', async () => {
  const stores = [
    { id: 'S1', name: 'setpiece' },
    { id: 'S2', name: 'other' },
    { id: 'S3', name: 'setpiece' },
  ];
  // pageSize 1 puts the two matches on different pages: the continuation token is followed.
  await withStub({ stores, pageSize: 1 }, async (stub, f) => {
    const r = await run(stub, f);
    assert.equal(r.code, 3, r.out);
    assert.match(r.out, /2 or more stores named setpiece; refusing/);
    assert.equal(existsSync(f.out), false);
    assert.equal(stub.seen.storeCreates, 0);
    assert.equal(stub.seen.modelWrites, 0);
  });
});

test('fga-init-drift-refused: a written model that differs from model.json exits 4 and fga.env is not written', async () => {
  await withStub({}, async (stub, f) => {
    writeModel(f, MODEL_A, MODEL_B); // the fake CLI "composes" something else than the generator did
    const r = await run(stub, f);
    assert.equal(r.code, 4, r.out);
    assert.match(r.out, /differs from/);
    assert.equal(existsSync(f.out), false);
  });
});

test('fga-init-clean-dir: fga runs in an empty directory outside the repository with explicit flags', async () => {
  await withStub({}, async (stub, f) => {
    const r = await run(stub, f);
    assert.equal(r.code, 0, r.out);
    const [c] = calls(f);
    assert.ok(c, 'fga was not called');
    assert.ok(c.cwd.startsWith(f.tmp + '/'), `cwd ${c.cwd} is not under the temporary directory`);
    assert.ok(!c.cwd.startsWith(repoRoot), 'cwd is inside the repository');
    assert.deepEqual(c.entries, []);
    assert.deepEqual(c.args.slice(0, 2), ['model', 'write']);
    const flags = Object.fromEntries(c.args.slice(2).reduce((acc, v, i, a) => (i % 2 ? acc : [...acc, [v, a[i + 1]]]), []));
    assert.equal(flags['--api-url'], stub.url);
    assert.equal(flags['--api-token'], KEY);
    assert.equal(flags['--store-id'], '01STORE1');
    assert.equal(flags['--file'], f.mod);
    assert.equal(existsSync(c.cwd), false, 'the temporary directory was not removed');
  });
});

test('fga-init-no-key-in-output: the key never appears in stdout or stderr, also on a refusal', async () => {
  await withStub({}, async (stub, f) => {
    const ok = await run(stub, f);
    assert.equal(ok.code, 0, ok.out);
    assert.ok(!ok.out.includes(KEY), ok.out);
    const bad = await run(stub, f, { FGA_KEY_FILE: f.key, FGA_API_URL: 'http://127.0.0.1:1' });
    assert.notEqual(bad.code, 0);
    assert.ok(!bad.out.includes(KEY), bad.out);
  });
  // A wrong key: the API answers 401 and the script fails without printing the key.
  await withStub({ key: 'another-key' }, async (stub, f) => {
    const r = await run(stub, f);
    assert.notEqual(r.code, 0);
    assert.ok(!r.out.includes(KEY), r.out);
    assert.ok(stub.seen.authFailures >= 1);
  });
});
