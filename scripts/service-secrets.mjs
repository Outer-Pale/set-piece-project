#!/usr/bin/env node
// The service-token part of secrets-init (CONTEXT D-28): for each service whose declarations carry a
// non-empty `calls`, one client secret file `client-<name>`. The service mounts its own at
// /run/secrets/chassis/client-secret; edge-auth mounts all of them and checks Basic credentials against them.
// Usage: node scripts/service-secrets.mjs --secrets <dir> [--root <repo>]
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

// Alphanumeric, as every platform password is (design-checkpoint 4.10): it travels in an HTTP Basic header.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const secret = () => Array.from({ length: 32 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

// The same walk as platform/generate/inputs.ts readDeclarationFiles, without its typebox import:
// scripts/secrets-init runs this on a plain checkout, before any `pnpm install` (as kafka-secrets.mjs, plan 04-12).
function readDeclarationFiles(root) {
  const dir = join(root, 'contracts');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .map((name) => join(dir, name, 'declarations.json'))
    .filter((path) => existsSync(path))
    .map((path) => ({ text: readFileSync(path, 'utf8') }));
}

/** Returns the names of the files written. Never returns or prints a secret. */
export function serviceSecrets({ secrets, root }) {
  mkdirSync(secrets, { recursive: true });
  const written = [];
  for (const file of readDeclarationFiles(root)) {
    const d = JSON.parse(file.text);
    if (!d.calls?.length) continue;
    const name = `client-${d.service.name}`;
    const path = join(secrets, name);
    if (existsSync(path)) continue;
    writeFileSync(path, secret(), { mode: 0o444 });
    written.push(name);
  }
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { secrets: { type: 'string' }, root: { type: 'string' } } });
  if (!values.secrets) {
    console.error('usage: node scripts/service-secrets.mjs --secrets <dir> [--root <repo>]');
    process.exit(2);
  }
  const root = resolve(values.root ?? join(import.meta.dirname, '..'));
  for (const name of serviceSecrets({ secrets: resolve(values.secrets), root })) console.log(`wrote ${name}`);
}
