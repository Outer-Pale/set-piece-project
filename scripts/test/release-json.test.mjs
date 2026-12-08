import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRelease, envName, readPublished } from '../release-json.mjs';

const d = (c) => c.repeat(64);
const ref = (svc, c) => `ghcr.io/outer-pale/${svc}@sha256:${d(c)}`;
const INIT = `ghcr.io/outer-pale/setpiece-init@sha256:${d('f')}`;
const base = { version: 'v1.0.0-rc.2', commit: '1'.repeat(40), tree: '2'.repeat(40), initImage: INIT };

test('envName maps a service to the Compose variable', () => {
  assert.equal(envName('sample-sink'), 'IMAGE_SAMPLE_SINK');
  assert.equal(envName('edge-auth'), 'IMAGE_EDGE_AUTH');
});

test('names every service by digest, IMAGE_INIT, the commit and its tree', () => {
  const release = buildRelease({ ...base, services: ['edge-auth', 'sample'], published: { 'edge-auth': ref('edge-auth', 'a'), sample: ref('sample', 'b') } });
  assert.deepEqual(release, {
    version: 'v1.0.0-rc.2',
    commit: base.commit,
    tree: base.tree,
    images: { IMAGE_EDGE_AUTH: ref('edge-auth', 'a'), IMAGE_INIT: INIT, IMAGE_SAMPLE: ref('sample', 'b') },
  });
});

test('copies an unchanged service from the previous release', () => {
  const previous = { version: 'v1.0.0-rc.1', images: { IMAGE_EDGE_AUTH: ref('edge-auth', 'c'), IMAGE_SAMPLE: ref('sample', 'd'), IMAGE_INIT: INIT } };
  const release = buildRelease({ ...base, services: ['edge-auth', 'sample'], published: { sample: ref('sample', 'b') }, previous });
  assert.equal(release.images.IMAGE_EDGE_AUTH, ref('edge-auth', 'c'));
  assert.equal(release.images.IMAGE_SAMPLE, ref('sample', 'b'));
});

test('refuses a service with no published image and none in the previous release', () => {
  assert.throws(() => buildRelease({ ...base, services: ['edge-auth', 'sample'], published: { sample: ref('sample', 'b') } }), /edge-auth: no published image/);
});

test('refuses a tag, a wrong repository or a short digest', () => {
  for (const bad of ['ghcr.io/outer-pale/sample:latest', ref('other', 'a'), 'ghcr.io/outer-pale/sample@sha256:abc']) {
    assert.throws(() => buildRelease({ ...base, services: ['sample'], published: { sample: bad } }), /sample: /, bad);
  }
  assert.throws(() => buildRelease({ ...base, initImage: 'ghcr.io/outer-pale/setpiece-init:latest', services: ['sample'], published: { sample: ref('sample', 'a') } }), /IMAGE_INIT/);
});

test('a service the previous release had and this one does not is left out', () => {
  const previous = { images: { IMAGE_ROLLBACK_PROBE: ref('rollback-probe', 'e'), IMAGE_INIT: INIT } };
  const release = buildRelease({ ...base, services: ['sample'], published: { sample: ref('sample', 'a') }, previous });
  assert.deepEqual(Object.keys(release.images), ['IMAGE_INIT', 'IMAGE_SAMPLE']);
});

test('readPublished reads image-<svc>/image-ref.txt folders from download-artifact', () => {
  const dir = mkdtempSync(join(tmpdir(), 'published-'));
  mkdirSync(join(dir, 'image-sample'));
  writeFileSync(join(dir, 'image-sample', 'image-ref.txt'), `${ref('sample', 'a')}\n`);
  mkdirSync(join(dir, 'unrelated'));
  assert.deepEqual(readPublished(dir), { sample: ref('sample', 'a') });
});
