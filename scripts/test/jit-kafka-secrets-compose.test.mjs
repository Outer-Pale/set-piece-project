import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kafkaSecrets } from '../kafka-secrets.mjs';

const require = createRequire(new URL('../../platform/generate/package.json', import.meta.url));
// repo-checks runs scripts/test/ without an install, so skip there; the generate workflow installs yaml and runs it.
let parse;
try { ({ parse } = require('yaml')); } catch {}
const skip = parse ? false : 'yaml is not installed (the generate workflow runs this test)';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

// secrets-init writes the Kafka password files; the generated Compose file names them as ./secrets/svc-<name>. Compose
// refuses to start when a named secret file is missing, so the two lists must be the same for the committed contracts.
test('kafka-secrets writes exactly the svc-* secret files the committed compose.services.yaml points at', { skip }, () => {
  const compose = parse(readFileSync(join(root, 'compose.services.yaml'), 'utf8'));
  const wanted = Object.entries(compose.secrets ?? {})
    .filter(([name]) => name.startsWith('svc-'))
    .map(([name, v]) => {
      assert.equal(v.file, `./secrets/${name}`);
      return name;
    })
    .sort();
  assert.deepEqual(wanted, ['svc-permissions', 'svc-sample', 'svc-sample-sink']);
  const secrets = mkdtempSync(join(tmpdir(), 'jit-kafkasecrets-'));
  try {
    assert.deepEqual(kafkaSecrets({ secrets, root }).sort(), wanted);
    assert.deepEqual(readdirSync(secrets).sort(), wanted);
    for (const n of wanted) assert.match(readFileSync(join(secrets, n), 'utf8'), /^[A-Za-z0-9]{32}$/);
  } finally {
    rmSync(secrets, { recursive: true, force: true });
  }
});
