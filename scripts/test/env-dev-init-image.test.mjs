import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeInitImagePin } from '../env-dev-init-image.mjs';

const D = 'a'.repeat(64);
const PIN = `IMAGE_INIT=ghcr.io/outer-pale/setpiece-init@sha256:${D}`;

function fixture(pin, envDev) {
  const root = mkdtempSync(join(tmpdir(), 'initpin-'));
  mkdirSync(join(root, 'platform/images/init'), { recursive: true });
  writeFileSync(join(root, 'platform/images/init/pin.env'), pin);
  if (envDev !== undefined) writeFileSync(join(root, '.env.dev'), envDev);
  return root;
}

test('replaces an older IMAGE_INIT line and keeps the others', () => {
  const root = fixture(`${PIN}\n`, `IMAGE_SAMPLE=x@sha256:${'b'.repeat(64)}\nIMAGE_INIT=old\n`);
  try {
    writeInitImagePin({ root });
    const lines = readFileSync(join(root, '.env.dev'), 'utf8').trim().split('\n');
    assert.equal(lines.filter((l) => l.startsWith('IMAGE_INIT=')).length, 1);
    assert.ok(lines.includes(PIN));
    assert.ok(lines.includes(`IMAGE_SAMPLE=x@sha256:${'b'.repeat(64)}`));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('creates .env.dev when absent', () => {
  const root = fixture(`${PIN}\n`);
  try {
    writeInitImagePin({ root });
    assert.equal(readFileSync(join(root, '.env.dev'), 'utf8'), `${PIN}\n`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a pin without @sha256:<64 hex>', () => {
  for (const bad of ['IMAGE_INIT=ghcr.io/outer-pale/setpiece-init:latest\n', `IMAGE_INIT=ghcr.io/x@sha256:${'a'.repeat(63)}\n`, '']) {
    const root = fixture(bad, 'IMAGE_INIT=old\n');
    try {
      assert.throws(() => writeInitImagePin({ root }), /IMAGE_INIT/);
      assert.equal(readFileSync(join(root, '.env.dev'), 'utf8'), 'IMAGE_INIT=old\n');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});
