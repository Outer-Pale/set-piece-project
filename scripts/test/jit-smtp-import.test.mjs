// The realm's email settings, end to end without Docker: the operator's variables go through the Compose file's
// defaults, the real keycloak/init/import.sh (with a stand-in java that prints its environment) and the realm file's
// $(env:NAME:-default) substitutions, as keycloak-config-cli does them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** What keycloak-init gets from Compose for these operator settings. */
function composeEnv(file, operator) {
  const lines = [...read(file).matchAll(/^ {6}(SMTP_\w+): "?\$\{(\w+):-([^}]*)\}"?\s*$/gm)];
  assert.ok(lines.length > 0, `${file} passes no SMTP_ settings`);
  return Object.fromEntries(lines.map(([, name, from, def]) => [name, operator[from] || def])); // `:-` also replaces an empty value
}

/** Runs the import and returns its result, with the realm's smtpServer as Keycloak would get it when java was reached. */
function run(file, operator, seed = 'false') {
  const dir = mkdtempSync(join(tmpdir(), 'jit-smtp-'));
  try {
    writeFileSync(join(dir, 'keycloak_admin_password'), 'admin-password');
    writeFileSync(join(dir, 'import.sh'), read('keycloak/init/import.sh').replaceAll('/run/secrets/', `${dir}/`));
    writeFileSync(join(dir, 'java'), '#!/bin/sh\necho JAVA-RAN\nexec env\n');
    chmodSync(join(dir, 'java'), 0o755);
    const r = spawnSync('bash', [join(dir, 'import.sh')], {
      encoding: 'utf8',
      env: { PATH: `${dir}:${process.env.PATH}`, SEED_TEST_USERS: seed, ...composeEnv(file, operator) },
    });
    const ran = /^JAVA-RAN$/m.test(r.stdout);
    let smtp, reset;
    if (ran) {
      const env = Object.fromEntries(r.stdout.split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
      const realm = JSON.parse(read(seed === 'true' ? 'keycloak/realm.test.json' : 'keycloak/realm.json'));
      reset = env.RESET_PASSWORD_ALLOWED ?? /:-(\w+)\)/.exec(realm.resetPasswordAllowed)[1];
      smtp = Object.fromEntries(Object.entries(realm.smtpServer).map(([k, v]) => [k, String(v).replace(/\$\(env:(\w+)(?::-([^)]*))?\)/g, (_, name, def) => {
        const value = env[name] ?? def;
        assert.notEqual(value, undefined, `${name} is not set and has no default, so the import would fail`);
        return value;
      })]));
    }
    return { status: r.status, stderr: r.stderr, ran, smtp, reset };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FILES = ['compose.base.yaml', 'compose.coolify.yaml'];
const pick = ({ host, port, from, user, ssl, starttls, auth }) => ({ host, port, from, user, ssl, starttls, auth });

test('jit-smtp-modes: the port chooses TLS or STARTTLS, and a user turns sign-in on', () => {
  for (const file of FILES) {
    for (const seed of ['false', 'true']) {
      const tls = run(file, { SMTP_HOST: 'smtp.example.test', SMTP_USER: 'mailer', SMTP_FROM: 'a@example.test' }, seed);
      assert.equal(tls.status, 0, tls.stderr);
      assert.equal(tls.reset, 'true', 'with email, the sign-in page offers a reset (plan 1.5)');
      assert.deepEqual(pick(tls.smtp), { host: 'smtp.example.test', port: '465', from: 'a@example.test', user: 'mailer', ssl: 'true', starttls: 'false', auth: 'true' });

      const upgrade = run(file, { SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_FROM: 'a@example.test' }, seed);
      assert.equal(upgrade.status, 0, upgrade.stderr);
      assert.deepEqual(pick(upgrade.smtp), { host: 'smtp.example.test', port: '587', from: 'a@example.test', user: '', ssl: 'false', starttls: 'true', auth: 'false' });
    }
  }
});

test('jit-smtp-off: no mail server never stops the import, and a server with no sender stops it by name', () => {
  for (const file of FILES) {
    // Nothing set, and SMTP_HOST cleared with the rest left behind.
    for (const operator of [{}, { SMTP_USER: 'mailer', SMTP_PORT: '587', SMTP_FROM: 'a@example.test' }]) {
      const off = run(file, operator);
      assert.equal(off.status, 0, off.stderr);
      assert.ok(off.ran, 'the realm import did not run');
      assert.equal(off.smtp.host, '');
      assert.equal(off.reset, 'false', 'without email, a reset link could never arrive (plan 1.5)');
      assert.notEqual(off.smtp.from, '', 'Keycloak refuses a realm with an empty sender');
    }
    const bad = run(file, { SMTP_HOST: 'smtp.example.test' });
    assert.notEqual(bad.status, 0);
    assert.equal(bad.ran, false, 'the realm was imported without a sender');
    assert.match(bad.stderr, /SMTP_FROM/);
  }
});
