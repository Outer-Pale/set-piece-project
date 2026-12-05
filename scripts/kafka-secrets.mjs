#!/usr/bin/env node
// The Kafka part of secrets-init (CONTEXT D-18): for each service whose declarations carry at least one
// event subscription, one password file `svc-<name>`, read by kafka-init to make the service's read-only user.
// Usage: node scripts/kafka-secrets.mjs --secrets <dir> [--root <repo>]
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { readDeclarationFiles } from '../platform/generate/inputs.ts';

// Alphanumeric only: `kafka-configs --add-config SCRAM-SHA-512=[password=...]` cannot parse `,`, `]` or `=`.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const password = () => Array.from({ length: 32 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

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
