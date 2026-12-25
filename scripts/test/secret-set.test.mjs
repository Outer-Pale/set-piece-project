// Secrets the operator supplies (OP-468): the real scripts/secret-set and scripts/secrets-init, copied into a
// throwaway checkout with one supplied and one generated entry, and stand-in node helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = resolve(fileURLToPath(import.meta.url), '../..');

function checkout() {
  const repo = mkdtempSync(join(tmpdir(), 'secret-set-'));
  mkdirSync(join(repo, 'scripts'));
  mkdirSync(join(repo, 'platform'));
  for (const f of ['secrets-init', 'secret-set']) copyFileSync(join(SCRIPTS, f), join(repo, 'scripts', f));
  for (const f of ['db-secrets.mjs', 'kafka-secrets.mjs', 'service-secrets.mjs']) writeFileSync(join(repo, 'scripts', f), '');
  writeFileSync(join(repo, 'platform/secrets.base.yaml'), 'secrets:\n  smtp_password: supplied\n  made: password\n');
  const run = (script, args = [], input = '') => spawnSync('bash', [join(repo, 'scripts', script), ...args], { input, encoding: 'utf8' });
  const read = (name) => readFileSync(join(repo, 'secrets', name), 'utf8');
  return { repo, run, read };
}
const ok = (r) => assert.equal(r.status, 0, r.stderr);

test('with no value supplied, secrets-init writes an empty file, so Compose can mount it', () => {
  const c = checkout();
  ok(c.run('secrets-init'));
  assert.equal(c.read('smtp_password'), '');
  assert.equal(statSync(join(c.repo, 'secrets/smtp_password')).mode & 0o777, 0o444);
});

test('a supplied value survives secrets-init, can be changed and cleared, and leaves generated secrets alone', () => {
  const c = checkout();
  ok(c.run('secrets-init'));
  const made = c.read('made');
  for (const value of ['p$a"s\'s \\ wörd', 'line one\nline two', 'changed', '']) {
    const r = c.run('secret-set', ['smtp_password'], `${value}\n`);
    ok(r);
    if (value) assert.ok(!(r.stdout + r.stderr).includes(value), 'the value was printed');
    ok(c.run('secrets-init'));
    assert.equal(c.read('smtp_password'), value);
    assert.equal(statSync(join(c.repo, 'secrets/smtp_password')).mode & 0o777, 0o444);
  }
  assert.equal(c.read('made'), made);
  assert.deepEqual(readdirSync(join(c.repo, 'secrets')).sort(), ['made', 'smtp_password']);
});

test('setting the same value again does not touch the file, so nothing is recreated', () => {
  const c = checkout();
  ok(c.run('secrets-init'));
  ok(c.run('secret-set', ['smtp_password'], 'same'));
  const before = statSync(join(c.repo, 'secrets/smtp_password'), { bigint: true });
  ok(c.run('secret-set', ['smtp_password'], 'same\n'));
  const after = statSync(join(c.repo, 'secrets/smtp_password'), { bigint: true });
  assert.deepEqual([after.ino, after.ctimeNs], [before.ino, before.ctimeNs]);
});

test('a generated secret, an unknown name and a missing name are refused', () => {
  const c = checkout();
  ok(c.run('secrets-init'));
  const made = c.read('made');
  for (const args of [['made'], ['smtp.password'], ['../x'], []]) {
    const r = c.run('secret-set', args, 'v');
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /smtp_password/);
  }
  assert.equal(c.read('made'), made);
  assert.deepEqual(readdirSync(join(c.repo, 'secrets')).sort(), ['made', 'smtp_password']);
});

test('before the first deploy there is no secrets folder, and secret-set says so instead of making one', () => {
  const c = checkout();
  const r = c.run('secret-set', ['smtp_password'], 'v');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /first/);
  assert.ok(!readdirSync(c.repo).includes('secrets'));
});
