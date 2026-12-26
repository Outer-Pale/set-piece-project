// The stack workflow's B-4 check compares the secrets each container declares with spike/expected-secrets.json
// (spike/tests/secrets.sh). It needs docker compose, so a secret added to pg-init alone only fails there; this says so
// without Docker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../..');

test('jit-pg-init-expected-secrets: the stack check expects the secrets pg-init declares', () => {
  const compose = readFileSync(join(root, 'compose.base.yaml'), 'utf8');
  const block = compose.match(/^  pg-init:\n((?: {4}.*\n|\s*\n)+)/m)?.[1] ?? assert.fail('no pg-init in compose.base.yaml');
  const declared = (block.match(/^ {4}secrets: \[(.*)\]/m)?.[1] ?? assert.fail('pg-init has no secrets list')).split(',').map((s) => s.trim()).sort();
  const expected = JSON.parse(readFileSync(join(root, 'spike/expected-secrets.json'), 'utf8'));
  for (const map of ['base', 'overlay']) assert.deepEqual([...expected[map]['pg-init']].sort(), declared, map);
});
