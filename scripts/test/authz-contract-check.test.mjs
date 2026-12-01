import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'authz-contract-check.mjs');

// The installed chassis-authz copy, as the package ships it (keys in authoring order, compact arrays).
const grant = '{\n  "$schema": "https://json-schema.org/draft/2020-12/schema",\n  "type": "object",\n  "required": ["object", "version"],\n  "properties": { "version": { "type": "integer" }, "object": { "type": "string" } }\n}\n';
// The same schema as `chassis declarations export` writes it into contracts/permissions/schemas: sorted keys, two-space indent.
const grantExported = `${JSON.stringify(
  {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    properties: { object: { type: 'string' }, version: { type: 'integer' } },
    required: ['object', 'version'],
    type: 'object',
  },
  null,
  2,
)}\n`;
const grants = '{ "type": "object", "required": ["object"] }\n';
const revokes = '{ "type": "object", "additionalProperties": false }\n';

function write(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
}

function fixture({ installed = {}, contract = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'authz-contract-'));
  write(join(root, 'installed'), {
    'permissions.grant.v1/1.json': grant,
    'bodies/grants.v1.json': grants,
    'bodies/revokes.v1.json': revokes,
    ...installed,
  });
  write(join(root, 'contract'), {
    'schemas/permissions.grant.v1/1.json': grantExported,
    'bodies/grants.v1.json': grants,
    'bodies/revokes.v1.json': revokes,
    ...contract,
  });
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [script, '--installed', join(root, 'installed'), '--contract', join(root, 'contract')], { encoding: 'utf8' });
}

test('contract-equal-passes', () => {
  const root = fixture();
  try {
    const r = run(root);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /AUTHZ-CONTRACT-OK/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test('contract-changed-fails', () => {
  for (const [side, rel, text] of [
    ['contract', 'bodies/revokes.v1.json', revokes.replace('false', 'true')],
    ['contract', 'bodies/grants.v1.json', `${grants} `],
    ['installed', 'permissions.grant.v1/1.json', grant.replace('integer', 'number')],
    ['contract', 'schemas/permissions.grant.v1/1.json', grantExported.replace('"object"', '"objekt"')],
  ]) {
    const root = fixture({ [side]: { [rel]: text } });
    try {
      const r = run(root);
      assert.equal(r.status, 1, `${side} ${rel}: ${r.stdout}`);
      assert.doesNotMatch(r.stdout, /AUTHZ-CONTRACT-OK/);
      const name = rel.replace(/^schemas\//, '');
      assert.match(r.stderr, new RegExp(name.replaceAll('.', '\\.')), `${side} ${rel}: ${r.stderr}`);
    } finally {
      rmSync(root, { recursive: true });
    }
  }
});

test('contract-missing-fails', () => {
  for (const [side, rel] of [
    ['contract', 'bodies/grants.v1.json'],
    ['installed', 'bodies/revokes.v1.json'],
    ['contract', 'schemas/permissions.grant.v1/1.json'],
    ['installed', 'permissions.grant.v1/1.json'],
  ]) {
    const root = fixture();
    try {
      rmSync(join(root, side, rel));
      const r = run(root);
      assert.equal(r.status, 1, `${side} ${rel}: ${r.stdout}`);
      const name = rel.replace(/^schemas\//, '');
      assert.match(r.stderr, new RegExp(name.replaceAll('.', '\\.')), `${side} ${rel}: ${r.stderr}`);
      assert.match(r.stderr, /missing/);
    } finally {
      rmSync(root, { recursive: true });
    }
  }
});
