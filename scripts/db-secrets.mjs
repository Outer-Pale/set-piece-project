#!/usr/bin/env node
// The database part of secrets-init (CONTEXT D-07, D-11): for each service whose declarations
// carry `database`, a password file per role (owner, app, cdc) and a .scram verifier beside it.
// Usage: node scripts/db-secrets.mjs --secrets <dir> [--root <repo>]
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { scramVerifier } from './scram.mjs';
import { dbName } from '../platform/generate/db-name.ts';

const ROLES = ['owner', 'app', 'cdc'];
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const password = () => Array.from({ length: 32 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

// The same walk as platform/generate/inputs.ts readDeclarationFiles, without its typebox import:
// scripts/secrets-init runs this on a plain checkout, before any `pnpm install` (plan 03-13).
function readDeclarationFiles(root) {
  const dir = join(root, 'contracts');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .map((name) => join(dir, name, 'declarations.json'))
    .filter((path) => existsSync(path))
    .map((path) => ({ text: readFileSync(path, 'utf8') }));
}

function writeSecret(path, value) {
  writeFileSync(path, value, { mode: 0o444 });
}

/** Returns the names of the files written. Never returns or prints a password. */
export function dbSecrets({ secrets, root }) {
  mkdirSync(secrets, { recursive: true });
  const written = [];
  for (const file of readDeclarationFiles(root)) {
    const d = JSON.parse(file.text);
    if (!d.database) continue;
    const db = dbName(d.service.name);
    for (const role of ROLES) {
      const pw = join(secrets, `${db}_${role}`);
      const scram = `${pw}.scram`;
      const fresh = !existsSync(pw);
      if (fresh) {
        writeSecret(pw, password());
        written.push(`${db}_${role}`);
      }
      if (fresh || !existsSync(scram)) {
        writeSecret(scram, scramVerifier(readFileSync(pw, 'utf8')));
        written.push(`${db}_${role}.scram`);
      }
    }
  }
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { secrets: { type: 'string' }, root: { type: 'string' } } });
  if (!values.secrets) {
    console.error('usage: node scripts/db-secrets.mjs --secrets <dir> [--root <repo>]');
    process.exit(2);
  }
  const root = resolve(values.root ?? join(import.meta.dirname, '..'));
  for (const name of dbSecrets({ secrets: resolve(values.secrets), root })) console.log(`wrote ${name}`);
}
