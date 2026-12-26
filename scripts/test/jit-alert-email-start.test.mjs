// Grafana's email settings, end to end without Docker: the operator's variables go through the Compose file's defaults,
// the real grafana/start.sh (with a stand-in run-all.sh that prints its environment), and the $__env{} and $NAME
// expansions Grafana makes in custom.ini and the contact point file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');
if (!existsSync(join(ROOT, 'grafana/start.sh'))) process.exit(77);
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const FILES = ['compose.base.yaml', 'compose.coolify.yaml'];

/** The environment Compose gives otel-lgtm for these operator settings. */
function composeEnv(file, operator) {
  const block = /^ {2}otel-lgtm:\n((?: {3,}.*\n|\s*\n)+)/m.exec(read(file))?.[1];
  assert.ok(block, `${file} has no otel-lgtm service`);
  const env = Object.fromEntries([...block.matchAll(/^ {6}([A-Z][A-Z0-9_]*): (.*)$/gm)].map(([, name, raw]) => [
    name,
    raw.replace(/^"(.*)"$/, '$1').replace(/\$\{(\w+):-([^}]*)\}/g, (_, from, def) => operator[from] || def), // `:-` also replaces an empty value
  ]));
  assert.ok('ALERT_EMAIL_TO' in env, `${file} does not pass ALERT_EMAIL_TO`);
  return env;
}

/** Starts the container's command and returns what Grafana would be configured with. */
function start(file, operator) {
  const dir = mkdtempSync(join(tmpdir(), 'jit-alert-email-'));
  try {
    writeFileSync(join(dir, 'run-all.sh'), '#!/bin/sh\necho RUN-ALL\nexec env\n');
    chmodSync(join(dir, 'run-all.sh'), 0o755);
    writeFileSync(join(dir, 'start.sh'), read('grafana/start.sh').replaceAll('/otel-lgtm/', `${dir}/`));
    const r = spawnSync('bash', [join(dir, 'start.sh')], { encoding: 'utf8', env: { PATH: process.env.PATH, ...composeEnv(file, operator) } });
    assert.equal(r.status, 0, `${file} ${JSON.stringify(operator)}: ${r.stderr}`);
    const [said, printed] = r.stdout.split(/^RUN-ALL\n/m);
    assert.notEqual(printed, undefined, 'otel-lgtm itself was not started');
    const env = Object.fromEntries(printed.split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    const ini = /^\[smtp\]\n((?:(?!\[).*\n?)*)/m.exec(read('grafana/custom.ini'))?.[1] ?? '';
    const smtp = (key) => {
      const fromEnv = env[`GF_SMTP_${key.toUpperCase()}`]; // Grafana prefers a GF_ variable that is not empty
      return fromEnv || new RegExp(`^${key} *= *(.*)$`, 'm').exec(ini)?.[1].replace(/\$__env\{(\w+)\}/g, (_, n) => env[n] ?? '');
    };
    const raw = /^\s*addresses: *["']?(.*?)["']?\s*$/m.exec(read('grafana/alerting/email.yaml'))?.[1] ?? '';
    const to = raw.replace(/\$\{?(\w+)\}?/g, (_, n) => env[n] ?? '');
    return { said, to, enabled: smtp('enabled') === 'true', host: smtp('host'), user: smtp('user'), from: smtp('from_address') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const all = { ALERT_EMAIL_TO: 'ops@example.test', SMTP_HOST: 'smtp.example.test', SMTP_FROM: 'setpiece@example.test' };

test('jit-alert-email-on: once the three are set, Grafana mails exactly the address given, from the account given', () => {
  for (const file of FILES) {
    // The default port, and no user: a server that needs no sign-in must not turn alerts off.
    const plain = start(file, all);
    assert.deepEqual([plain.enabled, plain.to, plain.from, plain.host, plain.user], [true, all.ALERT_EMAIL_TO, all.SMTP_FROM, 'smtp.example.test:465', '']);
    // Several addresses, as docs/coolify.md says to write them, with a space after the `;`.
    const several = start(file, { ...all, ALERT_EMAIL_TO: 'a@example.test; b@example.test', SMTP_PORT: '587', SMTP_USER: 'mailer' });
    assert.deepEqual([several.enabled, several.to, several.from, several.host, several.user],
      [true, 'a@example.test; b@example.test', all.SMTP_FROM, 'smtp.example.test:587', 'mailer']);
  }
});

test('jit-alert-email-off: with any of the three missing or empty the stack still starts, email is off, and the log names what is missing', () => {
  const names = Object.keys(all);
  for (const file of FILES) {
    for (let set = 0; set < 7; set += 1) { // every combination but all three
      const has = names.filter((_, i) => set & (1 << i));
      const lacks = names.filter((n) => !has.includes(n));
      const off = start(file, Object.fromEntries(names.map((n) => [n, has.includes(n) ? all[n] : ''])));
      assert.equal(off.enabled, false, `email is on without ${lacks}`);
      assert.match(off.to, /^\S+@\S+$/, `without ${lacks} the contact point has no address, and Grafana refuses to start`);
      for (const n of lacks) assert.ok(off.said.includes(n), `the log does not say ${n} is missing: ${off.said}`);
      for (const n of has) assert.ok(!off.said.includes(n), `the log says ${n} is missing, and it is set: ${off.said}`);
    }
  }
});

test('a sender Grafana would refuse turns email off instead of stopping all monitoring', () => {
  for (const SMTP_FROM of ['Setpiece <setpiece@example.test>', 'setpiece@example.test ', 'setpiece']) {
    const off = start(FILES[0], { ...all, SMTP_FROM });
    assert.equal(off.enabled, false, SMTP_FROM);
    assert.match(off.said, /SMTP_FROM \(not a plain address\)/);
  }
});
