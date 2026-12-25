// scripts/up with supplied secrets (OP-468): the real scripts/up, secrets-init and secret-set in a throwaway checkout,
// with a stand-in docker that keeps containers: `rm` removes one, and `compose ... up` makes the missing ones now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = resolve(fileURLToPath(import.meta.url), '../..');
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); // file times are coarser than the clock

/** `mounts` maps each container to the secrets it mounts. */
function host(entries, mounts) {
  const dir = mkdtempSync(join(tmpdir(), 'jit-supplied-up-'));
  const repo = join(dir, 'repo');
  const bin = join(dir, 'bin');
  const state = join(dir, 'containers');
  const log = join(dir, 'calls.log');
  for (const d of [join(repo, 'scripts'), join(repo, 'platform'), join(repo, 'kong'), bin, state]) mkdirSync(d, { recursive: true });
  for (const f of ['up', 'compose', 'secrets-init', 'secret-set']) {
    copyFileSync(join(SCRIPTS, f), join(repo, 'scripts', f));
    chmodSync(join(repo, 'scripts', f), 0o755);
  }
  for (const f of ['db-secrets.mjs', 'kafka-secrets.mjs', 'service-secrets.mjs']) writeFileSync(join(repo, 'scripts', f), '');
  writeFileSync(join(repo, 'platform/compose.version'), '2.0.0\n');
  writeFileSync(join(repo, 'platform/services.txt'), 'postgres\n');
  writeFileSync(join(repo, 'platform/secrets.base.yaml'), `secrets:\n${entries}`);
  writeFileSync(join(repo, 'kong/kong.yaml'), '_format_version: "3.0"\n');
  writeFileSync(join(repo, 'compose.base.yaml'), 'services: {}\n');
  const all = Object.entries(mounts);
  const byFile = [...new Set(all.flatMap(([, s]) => s))].map((s) =>
    `  "ps "*"volume=${join(repo, 'secrets', s)}") for c in ${all.filter(([, m]) => m.includes(s)).map(([c]) => c).join(' ')}; do [ ! -e "${state}/$c" ] || echo "$c"; done ;;`);
  writeFileSync(join(bin, 'docker'), [
    '#!/usr/bin/env bash',
    `echo "docker $*" >> "${log}"`,
    'case "$*" in',
    '  "compose version --short") echo 9.9.9 ;;',
    ...byFile,
    '  *" ps -a -q "*) echo c0ffee ;;',
    `  "inspect -f {{.Created}} "*) cat "${state}/\${*: -1}" ;;`,
    '  "wait "*) echo 0 ;;',
    `  "rm "*) for c in "$@"; do case $c in rm | -*) ;; *) rm "${state}/$c" || exit 1 ;; esac; done ;;`,
    `  "compose "*" up "*) for c in ${all.map(([c]) => c).join(' ')}; do [ -e "${state}/$c" ] || date -u +%Y-%m-%dT%H:%M:%S.%NZ > "${state}/$c"; done ;;`,
    'esac',
    'exit 0',
    '',
  ].join('\n'));
  chmodSync(join(bin, 'docker'), 0o755);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(IMAGE_|SETPIECE_|COMPOSE_)|^(PUBLIC_URL|KONG_PUBLISH_PORT)$/.test(k)));
  const run = (script, args = [], input = '') =>
    spawnSync('bash', [join(repo, 'scripts', script), ...args], {
      input,
      cwd: dir,
      encoding: 'utf8',
      // A host whose clock is not on UTC: Docker reports UTC, file times are local.
      env: { ...env, TZ: 'America/New_York', PATH: `${bin}:${process.env.PATH}`, SETPIECE_ETC: join(dir, 'etc') },
    });
  /** Runs scripts/up and returns the containers it made again, by comparing when each was created. */
  const up = () => {
    const made = () => Object.fromEntries(all.map(([c]) => [c, existsSync(join(state, c)) ? readFileSync(join(state, c), 'utf8') : '']));
    const before = made();
    pause();
    if (existsSync(log)) rmSync(log);
    const r = run('up');
    pause();
    assert.equal(r.status, 0, r.stderr);
    const after = made();
    for (const [c] of all) assert.ok(after[c], `${c} is missing after scripts/up`);
    return { ...r, calls: readFileSync(log, 'utf8'), recreated: all.map(([c]) => c).filter((c) => before[c] !== after[c]) };
  };
  const set = (name, value) => {
    const r = run('secret-set', [name], value);
    assert.equal(r.status, 0, r.stderr);
    pause();
  };
  return { up, set, run, repo };
}

test('jit-up-recreates-exactly: each change recreates every container that mounts that secret, once, and no other', () => {
  const h = host('  smtp_password: supplied\n  made: password\n  backup_key: supplied\n', {
    mailer: ['smtp_password'],
    both: ['smtp_password', 'backup_key', 'made'],
    backup: ['backup_key'],
    postgres: ['made'],
  });
  assert.deepEqual(h.up().recreated, ['mailer', 'both', 'backup', 'postgres']); // the first run makes them all
  assert.deepEqual(h.up().recreated, []);

  h.set('backup_key', 'first-backup-value');
  const one = h.up();
  assert.deepEqual(one.recreated, ['both', 'backup']);
  assert.ok(!`${one.stdout}${one.stderr}${one.calls}`.includes('first-backup-value'));
  assert.deepEqual(h.up().recreated, []);

  h.set('smtp_password', 'mail-value');
  h.set('backup_key', 'second-backup-value');
  assert.deepEqual(h.up().recreated, ['mailer', 'both', 'backup']);
  assert.deepEqual(h.up().recreated, []);

  h.set('smtp_password', ''); // cleared: the container must stop using the old value
  assert.deepEqual(h.up().recreated, ['mailer', 'both']);
  assert.deepEqual(h.up().recreated, []);
});

test('jit-none-supplied: with no supplied entry scripts/up removes nothing, and secret-set refuses a generated secret', () => {
  const h = host('  made: password\n', { postgres: ['made'] });
  h.up();
  const again = h.up();
  assert.deepEqual(again.recreated, []);
  assert.doesNotMatch(again.calls, /^docker rm/m);
  const before = readFileSync(join(h.repo, 'secrets/made'), 'utf8');
  const r = h.run('secret-set', ['made'], 'mine');
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /usage/);
  assert.equal(readFileSync(join(h.repo, 'secrets/made'), 'utf8'), before);
});
