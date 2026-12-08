#!/usr/bin/env node
// The Kafka part of secrets-init (CONTEXT D-18): for each service whose declarations carry at least one
// event subscription, one password file `svc-<name>`, read by kafka-init to make the service's read-only user.
// Usage: node scripts/kafka-secrets.mjs --secrets <dir> [--root <repo>]
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

// Alphanumeric only: `kafka-configs --add-config SCRAM-SHA-512=[password=...]` cannot parse `,`, `]` or `=`.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const password = () => Array.from({ length: 32 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

// The same walk as platform/generate/inputs.ts readDeclarationFiles, without its typebox import:
// scripts/secrets-init runs this on a plain checkout, before any `pnpm install` (as db-secrets.mjs, plan 03-13).
function readDeclarationFiles(root) {
  const dir = join(root, 'contracts');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .map((name) => join(dir, name, 'declarations.json'))
    .filter((path) => existsSync(path))
    .map((path) => ({ text: readFileSync(path, 'utf8') }));
}

/** Returns the names of the files written. Never returns or prints a password. */
export function kafkaSecrets({ secrets, root }) {
  mkdirSync(secrets, { recursive: true });
  const written = [];
  for (const file of readDeclarationFiles(root)) {
    const d = JSON.parse(file.text);
    if (!d.events?.subscriptions?.length) continue;
    const name = `svc-${d.service.name}`;
    const path = join(secrets, name);
    if (existsSync(path)) continue;
    writeFileSync(path, password(), { mode: 0o444 });
    written.push(name);
  }
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { secrets: { type: 'string' }, root: { type: 'string' } } });
  if (!values.secrets) {
    console.error('usage: node scripts/kafka-secrets.mjs --secrets <dir> [--root <repo>]');
    process.exit(2);
  }
  const root = resolve(values.root ?? join(import.meta.dirname, '..'));
  for (const name of kafkaSecrets({ secrets: resolve(values.secrets), root })) console.log(`wrote ${name}`);
}
