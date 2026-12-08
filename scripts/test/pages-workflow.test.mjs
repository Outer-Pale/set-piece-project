import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// `yaml` is installed under platform/generate (the workspace package that owns it).
const require = createRequire(new URL('../../platform/generate/package.json', import.meta.url));
// repo-checks runs scripts/test/ without an install, so skip there; the generate workflow installs yaml and runs it.
let parse;
try { ({ parse } = require('yaml')); } catch {}
const skip = parse ? false : 'yaml is not installed (the generate workflow runs this test)';

const path = new URL('../../.github/workflows/pages.yml', import.meta.url);
const text = readFileSync(path, 'utf8');
const wf = parse ? parse(text) : {};
const job = wf.jobs?.pages;

test('the chassis Pages job is called by a full 40-hex SHA with a version comment', { skip }, () => {
  assert.match(job.uses, /^Outer-Pale\/chassis\/\.github\/workflows\/pages\.yml@[0-9a-f]{40}$/);
  assert.match(text, /pages\.yml@[0-9a-f]{40} # v\d+\.\d+\.\d+/);
});

test('deploy is true only on refs/heads/main', { skip }, () => {
  assert.equal(job.with.deploy, "${{ github.ref == 'refs/heads/main' }}");
});

test('top-level permissions are empty and the call grants only what the job needs', { skip }, () => {
  assert.deepEqual(wf.permissions, {});
  assert.deepEqual(job.permissions, { contents: 'read', pages: 'write', 'id-token': 'write' });
});

test('the workflow sets no pages concurrency group of its own', { skip }, () => {
  assert.equal(wf.concurrency, undefined);
  assert.equal(job.concurrency, undefined);
});
