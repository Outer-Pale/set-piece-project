// JiT (OUT-198): fga-init must see the committed fga/model.json as unchanged when the store already holds it in the
// shape real OpenFGA returns it (protobuf defaults: condition "", object "", module "", source_info null, an empty
// metadata.relations, plus the model id). Otherwise every `scripts/up` writes a new model and the services' fga.env
// changes on every run (D-30), or the after-write comparison refuses with exit 4.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..', '..', '..');
const script = join(here, '..', 'fga-init.sh');
const stubFile = join(here, 'stub-openfga.mjs');
const fakeFga = join(here, 'fake-fga.mjs');
const committedModel = join(repoRoot, 'fga', 'model.json');
const committedMod = join(repoRoot, 'fga', 'fga.mod');
const KEY = 'JIT_KEY_0123456789abcdef';

/** Adds the defaults OpenFGA's API returns for unset protobuf fields, which the CLI's JSON leaves out. */
function serverShape(model) {
  const m = structuredClone(model);
  const userset = (u) => {
    if (u === null || typeof u !== 'object') return;
    if (u.computedUserset) u.computedUserset = { object: '', ...u.computedUserset };
    if (u.tupleToUserset) {
      u.tupleToUserset.tupleset = { object: '', ...u.tupleToUserset.tupleset };
      u.tupleToUserset.computedUserset = { object: '', ...u.tupleToUserset.computedUserset };
    }
    for (const k of ['union', 'intersection']) if (u[k]?.child) u[k].child.forEach(userset);
    if (u.difference) {
      userset(u.difference.base);
      userset(u.difference.subtract);
    }
  };
  for (const t of m.type_definitions) {
    for (const r of Object.values(t.relations ?? {})) userset(r);
    if (t.metadata === undefined || t.metadata === null) {
      t.metadata = null;
      continue;
    }
    t.metadata.relations = t.metadata.relations ?? {};
    t.metadata.module = t.metadata.module ?? '';
    t.metadata.source_info = t.metadata.source_info ?? null;
    for (const r of Object.values(t.metadata.relations)) {
      r.directly_related_user_types = (r.directly_related_user_types ?? []).map((d) => ({ condition: '', ...d }));
      r.module = r.module ?? '';
      r.source_info = r.source_info ?? null;
    }
  }
  // The server puts the id first and lists types in its own order.
  return { id: '01EXISTINGMODEL', schema_version: m.schema_version, type_definitions: [...m.type_definitions].reverse(), conditions: m.conditions ?? {} };
}

function run(stub, dir, env = {}) {
  return new Promise((res) => {
    const child = spawn('bash', [script], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
        TMPDIR: join(dir, 'tmp'),
        FGA_API_URL: stub.url,
        FGA_KEY_FILE: join(dir, 'key'),
        FGA_MOD: committedMod,
        FGA_MODEL_JSON: committedModel,
        FGA_ENV_OUT: join(dir, 'generated', 'fga.env'),
        FAKE_FGA_LOG: join(dir, 'fga.log'),
        FAKE_FGA_MODEL_FILE: committedModel,
        ...env,
      },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => res({ code, out }));
  });
}

test('fga-init: the committed model, held by the store in the server shape, is unchanged and not written again', async () => {
  const { startStub } = await import(stubFile);
  const model = JSON.parse(readFileSync(committedModel, 'utf8'));
  const stub = await startStub({
    key: KEY,
    stores: [{ id: '01STOREX', name: 'setpiece' }],
    models: { '01STOREX': [serverShape(model)] },
  });
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'jit-fgainit-')));
  try {
    for (const d of ['bin', 'tmp', 'generated']) mkdirSync(join(dir, d));
    writeFileSync(join(dir, 'bin', 'fga'), `#!/bin/sh\nexec node ${fakeFga} "$@"\n`);
    chmodSync(join(dir, 'bin', 'fga'), 0o755);
    writeFileSync(join(dir, 'key'), KEY);
    writeFileSync(join(dir, 'fga.log'), '');

    const r = await run(stub, dir);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /model unchanged/);
    assert.equal(stub.seen.modelWrites, 0, `fga-init wrote the model again:\n${r.out}`);
    assert.equal(stub.seen.storeCreates, 0);
    assert.equal(
      readFileSync(join(dir, 'generated', 'fga.env'), 'utf8'),
      'AUTHZ__STORE_ID=01STOREX\nAUTHZ__MODEL_ID=01EXISTINGMODEL\n',
    );
  } finally {
    await stub.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
