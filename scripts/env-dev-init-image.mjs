#!/usr/bin/env node
// Writes the pinned init image line from platform/images/init/pin.env into .env.dev (plan 04-04; CONTEXT D-22).
// scripts/build-local calls writeInitImagePin once it lands. .env.dev is git-ignored and never committed.
// Usage: node scripts/env-dev-init-image.mjs [--root <repo>]
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PIN = /^IMAGE_INIT=[a-z0-9./_-]+@sha256:[0-9a-f]{64}$/;

export function writeInitImagePin({ root }) {
  const pinLines = readFileSync(join(root, 'platform/images/init/pin.env'), 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('IMAGE_INIT='));
  if (pinLines.length !== 1 || !PIN.test(pinLines[0])) {
    throw new Error('platform/images/init/pin.env must hold one IMAGE_INIT=<repo>@sha256:<64 hex> line');
  }
  const envPath = join(root, '.env.dev');
  const kept = existsSync(envPath)
    ? readFileSync(envPath, 'utf8').split('\n').filter((l) => l !== '' && !l.startsWith('IMAGE_INIT='))
    : [];
  const tmp = `${envPath}.tmp`;
  writeFileSync(tmp, [...kept, pinLines[0]].join('\n') + '\n');
  renameSync(tmp, envPath);
  return pinLines[0];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--root');
  const root = i > 0 ? resolve(process.argv[i + 1]) : resolve(fileURLToPath(import.meta.url), '../..');
  console.log(`wrote ${writeInitImagePin({ root })}`);
}
