// scripts/up's guards on a deployed host (plan 07-09; E09 spec REQ-10, REQ-11): the real script, copied into a
// throwaway git checkout, with a stand-in docker on PATH and a stand-in scripts/secrets-init. A refusal must come
// before anything starts, so a refused run makes no `docker compose ... up` call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const UP_SOURCE = resolve(fileURLToPath(import.meta.url), '../../up');
const d = (c) => c.repeat(64);
const EDGE = `ghcr.io/outer-pale/edge-auth@sha256:${d('a')}`;
const INIT = `ghcr.io/outer-pale/setpiece-init@sha256:${d('f')}`;
const SAMPLE = `ghcr.io/outer-pale/sample@sha256:${d('b')}`;
const IMAGES = { IMAGE_EDGE_AUTH: EDGE, IMAGE_INIT: INIT, IMAGE_SAMPLE: SAMPLE };

const script = (file, body) => {
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
};
const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();

/**
 * A committed checkout with scripts/up and the files it reads, a deployed-host marker and a kept release naming
 * this checkout's tree. `marked: false` leaves the marker out; `release: null` leaves the kept release out.
 */
function host({ marked = true, release = {}, env: dotenv } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'up-'));
  const repo = join(dir, 'repo');
  const etc = join(dir, 'etc');
  const log = join(dir, 'calls.log');
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  mkdirSync(join(repo, 'platform'));
  mkdirSync(join(repo, 'kong'));
  copyFileSync(UP_SOURCE, join(repo, 'scripts/up'));
  chmodSync(join(repo, 'scripts/up'), 0o755);
  copyFileSync(resolve(UP_SOURCE, '../compose'), join(repo, 'scripts/compose'));
  script(join(repo, 'scripts/secrets-init'), `echo "secrets-init" >> "${log}"`);
  script(join(repo, 'scripts/build-local'), `echo "build-local" >> "${log}"`);
  writeFileSync(join(repo, 'platform/compose.version'), '2.0.0\n');
  writeFileSync(join(repo, 'platform/services.txt'), 'postgres\n');
  writeFileSync(join(repo, 'platform/secrets.base.yaml'), 'secrets:\n  smtp_password: supplied\n  made: password\n');
  writeFileSync(join(repo, 'kong/kong.yaml'), '_format_version: "3.0"\n');
  writeFileSync(join(repo, 'compose.base.yaml'), 'services: {}\n');
  writeFileSync(join(repo, 'compose.services.yaml'), 'services: {}\n');
  writeFileSync(join(repo, '.gitignore'), '/.env\n/secrets/\n');
  execFileSync('git', ['init', '-q', repo]);
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'release');
  const tree = git(repo, 'rev-parse', 'HEAD^{tree}');
  writeFileSync(join(repo, '.env'), dotenv ?? `PUBLIC_URL=https://localhost\n${Object.entries(IMAGES).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);

  mkdirSync(etc);
  if (marked) writeFileSync(join(etc, 'deployed'), '');
  if (release !== null) {
    mkdirSync(join(etc, 'release'));
    writeFileSync(join(etc, 'release', 'release.json'), JSON.stringify({ version: 'v1.0.0', commit: git(repo, 'rev-parse', 'HEAD'), tree, images: IMAGES, ...release }));
  }

  const bin = join(dir, 'bin');
  mkdirSync(bin);
  script(join(bin, 'docker'), [
    `echo "docker $*" >> "${log}"`,
    'case "$*" in',
    '  "compose version --short") echo 9.9.9 ;;',
    '  *" ps -a -q "*) echo c0ffee ;;',
    '  *" ps -q otel-collector-health") echo side ;;',
    '  *" ps -q otel-collector") echo coll ;;',
    '  "inspect -f {{.State.StartedAt}} side") echo "${SIDE_STARTED:-2026-01-01T00:00:01Z}" ;;',
    '  "inspect -f {{.State.StartedAt}} coll") echo 2026-01-01T00:00:00.5Z ;;',
    '  "wait "*) echo 0 ;;',
    '  "ps -aq --filter volume="*"/secrets/smtp_password") echo mailer ;;',
    '  "ps -aq --filter volume="*) echo other ;;',
    '  "inspect -f {{.Created}} "*) echo "${CREATED:-2099-01-01T00:00:00.5Z}" ;;',
    'esac',
    'exit 0',
  ].join('\n'));
  return { dir, repo, etc, log, bin };
}

function up(h, args = [], env = {}) {
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('IMAGE_') && k !== 'SETPIECE_RELEASE'));
  const r = spawnSync('bash', [join(h.repo, 'scripts/up'), ...args], {
    encoding: 'utf8',
    env: { ...base, PATH: `${h.bin}:${process.env.PATH}`, SETPIECE_ETC: h.etc, ...env },
  });
  const calls = existsSync(h.log) ? readFileSync(h.log, 'utf8').trim().split('\n') : [];
  return { ...r, calls };
}

const started = (calls) => calls.filter((c) => / up /.test(c) || c === 'secrets-init' || c === 'build-local');

function refused(r, why) {
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, why);
  assert.deepEqual(started(r.calls), [], r.calls.join('\n'));
}

test('on a deployed host, the signed tree with the release\'s images comes up', () => {
  const h = host();
  const r = up(h, [], IMAGES);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.calls.includes('secrets-init'));
  assert.ok(r.calls.some((c) => c.startsWith('docker compose -f compose.base.yaml -f compose.services.yaml up -d --wait')), r.calls.join('\n'));
});

test('an edited tracked file (a generated kong.yaml) is refused before anything starts', () => {
  const h = host();
  writeFileSync(join(h.repo, 'kong/kong.yaml'), '_format_version: "3.0"\nservices: []\n');
  refused(up(h), /tracked files differ/);
});

test('a staged but uncommitted change to a tracked file is refused too', () => {
  const h = host();
  writeFileSync(join(h.repo, 'kong/kong.yaml'), 'edited\n');
  git(h.repo, 'add', 'kong/kong.yaml');
  refused(up(h), /tracked files differ/);
});

test('a clean checkout of another tree is refused', () => {
  const h = host({ release: { tree: '2'.repeat(40) } });
  refused(up(h), /not the signed tree/);
});

test('an IMAGE_ in .env that is not the release\'s is refused', () => {
  const h = host({ env: `IMAGE_EDGE_AUTH=${EDGE}\nIMAGE_INIT=${INIT}\nIMAGE_SAMPLE=ghcr.io/outer-pale/sample@sha256:${d('c')}\n` });
  refused(up(h), /IMAGE_SAMPLE in \.env is not the release's/);
});

test('an IMAGE_ the release does not name is refused, in .env or in the environment', () => {
  refused(up(host({ env: `IMAGE_EDGE_AUTH=${EDGE}\nIMAGE_INIT=${INIT}\nIMAGE_SAMPLE=${SAMPLE}\nIMAGE_EXTRA=x\n` })), /IMAGE_EXTRA is not in the release/);
  refused(up(host(), [], { IMAGE_OTHER: 'x' }), /IMAGE_OTHER is not in the release/);
});

test('an IMAGE_ line Compose would read differently from the guard is refused', () => {
  const lines = { IMAGE_EDGE_AUTH: EDGE, IMAGE_INIT: INIT, IMAGE_SAMPLE: SAMPLE };
  const good = Object.entries(lines).map(([k, v]) => `${k}=${v}`).join('\n');
  const other = `ghcr.io/outer-pale/sample@sha256:${d('c')}`;
  for (const line of [`  IMAGE_SAMPLE=${other}`, `IMAGE_SAMPLE = ${other}`, `IMAGE_SAMPLE: ${other}`, `\texport IMAGE_SAMPLE=${other}`, `export IMAGE_SAMPLE=${SAMPLE}`, `IMAGE_SAMPLE=${SAMPLE} # pinned`]) {
    refused(up(host({ env: `${good}\n${line}\n` })), /is not IMAGE_<NAME>=<image> as scripts\/deploy writes it/);
  }
});

test('the release images in .env with Windows line ends still come up', () => {
  const h = host({ env: Object.entries(IMAGES).map(([k, v]) => `${k}=${v}\r\n`).join('') });
  assert.equal(up(h).status, 0);
});

test('COMPOSE_ENV_FILES or COMPOSE_PROJECT_DIR, which move where Compose reads .env, is refused', () => {
  refused(up(host(), [], { COMPOSE_ENV_FILES: 'other.env' }), /COMPOSE_ENV_FILES is set/);
  refused(up(host(), [], { COMPOSE_PROJECT_DIR: '/tmp' }), /COMPOSE_PROJECT_DIR is set/);
});

test('a second plain scripts/up on a deployed host brings the services up from .env alone', () => {
  const r = up(host());
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.calls.some((c) => c.startsWith('docker compose -f compose.base.yaml -f compose.services.yaml up -d --wait')), r.calls.join('\n'));
});

test('a release image missing from .env is refused', () => {
  const h = host({ env: `IMAGE_EDGE_AUTH=${EDGE}\nIMAGE_INIT=${INIT}\n` });
  refused(up(h), /IMAGE_SAMPLE in \.env is not the release's/);
});

test('an exported IMAGE_ that differs from the release is refused, since Compose prefers it over .env', () => {
  const h = host();
  refused(up(h, [], { ...IMAGES, IMAGE_EDGE_AUTH: `ghcr.io/outer-pale/edge-auth@sha256:${d('e')}` }), /IMAGE_EDGE_AUTH in the environment/);
});

test('a deployed host with no kept release is refused', () => {
  refused(up(host({ release: null })), /no release in/);
});

test('SETPIECE_RELEASE points at the release scripts/deploy is bringing up', () => {
  const h = host();
  mkdirSync(join(h.etc, 'release.new'));
  writeFileSync(join(h.etc, 'release.new', 'release.json'), JSON.stringify({ tree: '3'.repeat(40), images: IMAGES }));
  refused(up(h, [], { SETPIECE_RELEASE: join(h.etc, 'release.new') }), /not the signed tree/);
  assert.equal(up(h).status, 0);
});

test('SETPIECE_RELEASE anywhere but the host\'s release folders is refused', () => {
  const h = host();
  refused(up(h, [], { SETPIECE_RELEASE: h.dir }), /SETPIECE_RELEASE must be/);
});

test('--dev is refused on a deployed host, before build-local', () => {
  refused(up(host(), ['--dev']), /--dev refused on a deployed host/);
});

test('without the marker, nothing is checked: a dirty tree and any images come up as before', () => {
  const h = host({ marked: false, release: null, env: 'IMAGE_EDGE_AUTH=anything\n' });
  writeFileSync(join(h.repo, 'kong/kong.yaml'), 'edited\n');
  const r = up(h);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.calls.some((c) => / up -d --wait /.test(c)));
  rmSync(h.dir, { recursive: true, force: true });
});

test('a Collector health sidecar started before its Collector is restarted, so it joins the Collector\'s namespace', () => {
  const restarts = (r) => r.calls.filter((c) => c.startsWith('docker restart'));
  const fresh = up(host({ marked: false }));
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.deepEqual(restarts(fresh), [], fresh.calls.join('\n'));
  const stale = up(host({ marked: false }), [], { SIDE_STARTED: '2026-01-01T00:00:00.25Z' });
  assert.equal(stale.status, 0, stale.stderr);
  assert.deepEqual(restarts(stale), ['docker restart side'], stale.calls.join('\n'));
  const last = (r, p) => r.calls.findLastIndex((c) => p.test(c));
  assert.ok(last(stale, /^docker restart/) < last(stale, / up -d --wait --wait-timeout 600/), stale.calls.join('\n'));
});

test('a container that mounts a supplied secret changed since it was created is removed, so it comes back with the new value', () => {
  const removed = (env) => {
    const h = host({ marked: false });
    mkdirSync(join(h.repo, 'secrets'));
    writeFileSync(join(h.repo, 'secrets/smtp_password'), 'hunter2');
    writeFileSync(join(h.repo, 'secrets/made'), 'x');
    const r = up(h, [], env);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!`${r.stdout}${r.stderr}`.includes('hunter2'));
    const rm = r.calls.filter((c) => c.startsWith('docker rm'));
    if (rm.length) assert.ok(r.calls.indexOf(rm[0]) < r.calls.findIndex((c) => / up /.test(c)), r.calls.join('\n'));
    return rm;
  };
  assert.deepEqual(removed({}), []);
  assert.deepEqual(removed({ CREATED: '2020-01-01T00:00:00.5Z' }), ['docker rm -f mailer']);
});
