// scripts/deploy (plans 07-07, 07-08): runs the real script, copied into a throwaway checkout, with stand-in curl,
// cosign, docker, git, openssl and scripts/up.
// The stand-in cosign refuses whatever FAIL_ON names, which is how an unsigned or wrongly signed file is modelled;
// the tests check deploy stops, starts nothing, and passes cosign the pins that make those refusals real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMIT, TREE, deployRoot } from './deploy-root.mjs';

const d = (c) => c.repeat(64);
const SAMPLE = `ghcr.io/outer-pale/sample@sha256:${d('b')}`;
const INIT = `ghcr.io/outer-pale/setpiece-init@sha256:${d('f')}`;
const EDGE = `ghcr.io/outer-pale/edge-auth@sha256:${d('a')}`;
const IDENTITY = 'https://github.com/Outer-Pale/set-piece-project/.github/workflows';

const release = (version, images) => ({ version, commit: COMMIT, tree: TREE, images });

function run(args, { release: rel = release('v1.0.0', { IMAGE_EDGE_AUTH: EDGE, IMAGE_INIT: INIT, IMAGE_SAMPLE: SAMPLE }), failOn = '', env = {}, before } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-'));
  const log = join(dir, 'calls.log');
  writeFileSync(join(dir, 'release.json'), JSON.stringify(rel));
  const tool = (name, body) => {
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  // curl -fsSL --retry 3 -o <out> <url>: release.json comes from the fixture, the bundle is any file.
  tool('curl', `out=$5; case "$6" in */release.json) cp "${dir}/release.json" "$out" ;; *) echo bundle > "$out" ;; esac`);
  tool('cosign', `[ -n "$FAIL_ON" ] && [[ "$*" == *"$FAIL_ON"* ]] && exit 1; exit 0`);
  tool('docker', 'exit 0');
  writeFileSync(join(dir, 'trusted_root.json'), '{}');
  const deploy = deployRoot(dir, dir, log);
  before?.(join(dir, 'repo'));
  const r = spawnSync('bash', [deploy, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAIL_ON: failOn, SETPIECE_ETC: dir, ...env } });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  return { ...r, calls, dir, repo: join(dir, 'repo') };
}

const cosignCalls = (calls) => calls.filter((c) => c.startsWith('cosign '));
const digestOf = (ref) => ref.split('@sha256:')[1];
const imageCall = (calls, ref) => cosignCalls(calls).find((c) => c.includes(`--digest ${digestOf(ref)}`));

const touched = (calls) => calls.filter((c) => /^(git|up|docker) /.test(c));

test('a signed release is verified, checked out at its commit and brought up with its images', () => {
  const r = run(['1.0.0']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /release v1\.0\.0 verified: release\.json and 3 images/);
  assert.equal(cosignCalls(r.calls).length, 4);
  // Every check comes before the checkout, and the checkout before scripts/up.
  const lastCosign = r.calls.findLastIndex((c) => c.startsWith('cosign '));
  const checkout = r.calls.indexOf(`git checkout --quiet --force --detach ${COMMIT}`);
  const up = r.calls.findIndex((c) => c.startsWith('up '));
  assert.ok(lastCosign < checkout && checkout < up, r.calls.join('\n'));
  assert.ok(r.calls.includes('git fetch --quiet origin main +refs/tags/v1.0.0:refs/tags/v1.0.0'));
  assert.equal(r.calls[up], `up  IMAGE_EDGE_AUTH=${EDGE} IMAGE_INIT=${INIT} IMAGE_SAMPLE=${SAMPLE} `);
  assert.ok(r.calls.includes(`up-release ${join(r.dir, 'release.new')}`), 'scripts/up was not pointed at the staged release');
  assert.equal(r.status, 0, 'the checkout rewrote the running script and it ran the new text');
  assert.ok(!r.calls.some((c) => c.includes('build-local') || c.includes('--dev')));
  assert.equal(readFileSync(join(r.dir, 'deployed'), 'utf8'), '');
  assert.deepEqual(readdirSync(join(r.dir, 'release')).sort(), ['IMAGE_EDGE_AUTH.sigstore.json', 'IMAGE_INIT.sigstore.json', 'IMAGE_SAMPLE.sigstore.json', 'release.json', 'release.json.sigstore.json']);
  assert.match(r.stdout, /release v1\.0\.0 is deployed/);
});

test('.env keeps its other settings and names exactly the release\'s images', () => {
  const r = run(['1.0.0'], { before: (repo) => writeFileSync(join(repo, '.env'), 'PUBLIC_URL=https://setpiece.example\nIMAGE_OLD=ghcr.io/outer-pale/old@sha256:00\nexport IMAGE_GONE=x\n  IMAGE_SAMPLE=stale\n') });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(r.repo, '.env'), 'utf8'), `PUBLIC_URL=https://setpiece.example\nIMAGE_EDGE_AUTH=${EDGE}\nIMAGE_INIT=${INIT}\nIMAGE_SAMPLE=${SAMPLE}\n`);
});

test('refuses a checkout whose tree is not the signed tree, before writing anything or starting', () => {
  const r = run(['1.0.0'], { env: { TREE: '3'.repeat(40) } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is not the signed tree/);
  assert.ok(!r.calls.some((c) => c.startsWith('up ') || c.startsWith('git checkout')), r.calls.join('\n'));
  assert.ok(!existsSync(join(r.dir, 'deployed')));
  assert.ok(!existsSync(join(r.repo, '.env')));
});

test('when scripts/up fails, the kept release is still the previous one', () => {
  const r = run(['1.0.0'], {
    env: { UP_FAIL: '1' },
  });
  assert.notEqual(r.status, 0);
  assert.ok(!r.stdout.includes('is deployed'));
  assert.ok(!existsSync(join(r.dir, 'release', 'release.json')), 'the failed release was kept as the current one');
  assert.ok(existsSync(join(r.dir, 'deployed')), 'the marker comes before anything starts');
});

test('refuses a release without IMAGE_EDGE_AUTH, which scripts/up would bring up empty', () => {
  const r = run(['1.0.0'], { release: release('v1.0.0', { IMAGE_INIT: INIT, IMAGE_SAMPLE: SAMPLE }) });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /names no IMAGE_EDGE_AUTH/);
  assert.deepEqual(touched(r.calls), []);
});

test('warns loudly when Kong serves the self-signed certificate, and only then', () => {
  const self = run(['1.0.0'], { env: { SUBJECT: 'CN=setpiece self-signed' }, before: (repo) => { mkdirSync(join(repo, 'secrets')); writeFileSync(join(repo, 'secrets/kong_tls.crt'), 'x'); } });
  assert.equal(self.status, 0, self.stderr);
  assert.match(self.stderr, /WARNING: Kong is serving the self-signed certificate secrets-init wrote \(secrets\/kong_tls\.crt\)/);
  const real = run(['1.0.0'], { before: (repo) => { mkdirSync(join(repo, 'secrets')); writeFileSync(join(repo, 'secrets/kong_tls.crt'), 'x'); } });
  assert.doesNotMatch(real.stderr, /WARNING/);
});

test('logs in to ghcr.io with the packages token when the host has one', () => {
  const home = mkdtempSync(join(tmpdir(), 'deploy-home-'));
  mkdirSync(join(home, '.config/setpiece'), { recursive: true });
  writeFileSync(join(home, '.config/setpiece/packages-token'), 'token');
  const r = run(['1.0.0'], { env: { HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.calls.includes('docker login ghcr.io --username setpiece --password-stdin'));
  assert.ok(!run(['1.0.0']).calls.some((c) => c.startsWith('docker login')));
});

test('release.json is verified against the exact platform-release identity at the tag', () => {
  const [blob] = cosignCalls(run(['v1.0.0-rc.1'], { release: release('v1.0.0-rc.1', { IMAGE_INIT: INIT }) }).calls);
  assert.match(blob, /^cosign verify-blob \S+ --new-bundle-format /);
  assert.match(blob, / --trusted-root \S+\/trusted_root\.json /);
  assert.ok(blob.includes(`--certificate-identity ${IDENTITY}/platform-release.yml@refs/tags/v1.0.0-rc.1`));
  assert.ok(blob.includes('--certificate-oidc-issuer https://token.actions.githubusercontent.com'));
  assert.ok(blob.includes('--certificate-github-workflow-repository Outer-Pale/set-piece-project'));
  assert.ok(blob.includes('--certificate-github-workflow-ref refs/tags/v1.0.0-rc.1'));
  assert.ok(blob.includes('--certificate-github-workflow-trigger push'));
});

test('a service image is pinned to the chassis workflow at a version tag, called from this repository on main', () => {
  const r = run(['1.0.0']);
  const image = imageCall(r.calls, SAMPLE);
  assert.match(image, /^cosign verify-blob-attestation --new-bundle-format --bundle \S+\/IMAGE_SAMPLE\.sigstore\.json --trusted-root /);
  assert.ok(image.includes('--type https://sigstore.dev/cosign/sign/v1'));
  assert.ok(r.calls.some((c) => c.startsWith('curl ') && c.endsWith('/releases/download/v1.0.0/IMAGE_SAMPLE.sigstore.json')));
  assert.ok(image.includes('--certificate-identity-regexp ^https://github\\.com/Outer-Pale/chassis/\\.github/workflows/release\\.yml@refs/tags/v[0-9]+\\.[0-9]+\\.[0-9]+$'));
  assert.ok(image.includes('--certificate-github-workflow-repository Outer-Pale/set-piece-project'));
  assert.ok(image.includes('--certificate-github-workflow-ref refs/heads/main'));
  assert.ok(image.includes('--certificate-github-workflow-trigger push'));
});

test('the init image is pinned to Setpiece\'s own init-image workflow, not the chassis one', () => {
  const init = imageCall(run(['1.0.0']).calls, INIT);
  assert.ok(init.includes(`--certificate-identity ${IDENTITY}/init-image.yml@refs/heads/main`));
  assert.ok(!init.includes('chassis'));
});

for (const [what, failOn] of [
  ['an unsigned or foreign release.json', 'release.json.sigstore.json'],
  ['an unsigned service image', digestOf(SAMPLE)],
  ['an init image not signed by init-image.yml', digestOf(INIT)],
]) {
  test(`refuses ${what} and starts nothing`, () => {
    const r = run(['1.0.0'], { failOn });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /scripts\/deploy: .*not signed/);
    assert.deepEqual(touched(r.calls), []);
  });
}

test('refuses a release.json that names another version', () => {
  const r = run(['1.0.1']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /names version v1\.0\.0, not v1\.0\.1/);
});

test('refuses an image not named by digest', () => {
  const r = run(['1.0.0'], { release: release('v1.0.0', { IMAGE_EDGE_AUTH: EDGE, IMAGE_INIT: INIT, IMAGE_SAMPLE: 'ghcr.io/outer-pale/sample:latest' }) });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /IMAGE_SAMPLE: .* is not an image by digest/);
});

test('refuses a release with no IMAGE_INIT', () => {
  const r = run(['1.0.0'], { release: release('v1.0.0', { IMAGE_EDGE_AUTH: EDGE, IMAGE_SAMPLE: SAMPLE }) });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /names no IMAGE_INIT/);
});

for (const [args, env, message] of [
  [['1.0.0', '--dev'], {}, /--dev is refused/],
  [['-f', 'compose.dev.yaml', '1.0.0'], {}, /compose\.dev\.yaml is refused/],
  [['1.0.0'], { COMPOSE_FILE: 'compose.base.yaml:compose.dev.yaml' }, /COMPOSE_FILE names compose\.dev\.yaml/],
  [['1.0'], {}, /'1\.0' is not a release version/],
]) {
  test(`refuses ${[...args, ...Object.values(env)].join(' ')} before fetching anything`, () => {
    const r = run(args, { env });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, message);
    assert.deepEqual(r.calls, []);
  });
}

test('with no version it prints usage', () => {
  const r = run([]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Usage: scripts\/deploy <version>/);
});

test('--init caches the trusted root cosign fetched through TUF', () => {
  const home = mkdtempSync(join(tmpdir(), 'deploy-home-'));
  const targets = join(home, '.sigstore/root/tuf-repo-cdn.sigstore.dev/targets');
  mkdirSync(targets, { recursive: true });
  writeFileSync(join(targets, 'trusted_root.json'), '{"root":1}');
  const etc = mkdtempSync(join(tmpdir(), 'deploy-etc-'));
  const r = run(['--init'], { env: { HOME: home, SETPIECE_ETC: join(etc, 'setpiece') } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(cosignCalls(r.calls), ['cosign initialize']);
  assert.equal(readFileSync(join(etc, 'setpiece/trusted_root.json'), 'utf8'), '{"root":1}');
});

test('refuses an image variable that is not IMAGE_<NAME> before fetching its bundle', () => {
  for (const key of ['IMAGE_../x', 'image_sample']) {
    const r = run(['1.0.0'], { release: release('v1.0.0', { IMAGE_EDGE_AUTH: EDGE, IMAGE_INIT: INIT, [key]: SAMPLE }) });
    assert.equal(r.status, 1, key);
    assert.match(r.stderr, /names an image variable/);
    assert.ok(!r.calls.some((c) => c.startsWith('curl ') && c.includes(key)), `${key} was fetched`);
  }
});

test('refuses a signed commit that is not on main, before checking it out or starting (skeleton review M28)', () => {
  const r = run(['1.0.0'], { env: { NOT_ON_MAIN: '1' } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /is not on main/);
  assert.ok(r.calls.includes(`git merge-base --is-ancestor ${COMMIT} origin/main`), r.calls.join('\n'));
  assert.ok(!r.calls.some((c) => c.startsWith('up ') || c.startsWith('git checkout')), r.calls.join('\n'));
  assert.ok(!existsSync(join(r.dir, 'deployed')));
});
