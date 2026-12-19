// scripts/secrets-init's Kong certificate (OP-422): the real script, copied into a throwaway checkout with one
// certificate entry and stand-in node helpers, must name kong as well as localhost, so a container on the edge
// network can call https://kong:8443 and verify the name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = resolve(fileURLToPath(import.meta.url), '../../secrets-init');

test('secrets-init-kong-san: the self-signed certificate names kong, localhost and 127.0.0.1', () => {
  const repo = mkdtempSync(join(tmpdir(), 'secrets-init-'));
  try {
    mkdirSync(join(repo, 'scripts'));
    mkdirSync(join(repo, 'platform'));
    copyFileSync(SOURCE, join(repo, 'scripts/secrets-init'));
    chmodSync(join(repo, 'scripts/secrets-init'), 0o755);
    for (const f of ['db-secrets.mjs', 'kafka-secrets.mjs', 'service-secrets.mjs']) writeFileSync(join(repo, 'scripts', f), '');
    writeFileSync(join(repo, 'platform/secrets.base.yaml'), 'secrets:\n  kong_tls: certificate\n');
    execFileSync(join(repo, 'scripts/secrets-init'), { stdio: 'pipe' });
    const ext = execFileSync('openssl', ['x509', '-in', join(repo, 'secrets/kong_tls.crt'), '-noout', '-ext', 'subjectAltName'], { encoding: 'utf8' });
    const names = ext.split('\n')[1].trim().split(/,\s*/).sort();
    assert.deepEqual(names, ['DNS:kong', 'DNS:localhost', 'IP Address:127.0.0.1']);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
