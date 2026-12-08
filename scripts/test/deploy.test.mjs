// scripts/deploy, part 1 (plan 07-07): runs the real script with stand-in curl, cosign and docker on PATH.
// The stand-in cosign refuses whatever FAIL_ON names, which is how an unsigned or wrongly signed file is modelled;
// the tests check deploy stops, starts nothing, and passes cosign the pins that make those refusals real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEPLOY = resolve(fileURLToPath(import.meta.url), '../../deploy');
const d = (c) => c.repeat(64);
const SAMPLE = `ghcr.io/outer-pale/sample@sha256:${d('b')}`;
const INIT = `ghcr.io/outer-pale/setpiece-init@sha256:${d('f')}`;
const IDENTITY = 'https://github.com/Outer-Pale/set-piece-project/.github/workflows';

function run(args, { release = { version: 'v1.0.0', images: { IMAGE_INIT: INIT, IMAGE_SAMPLE: SAMPLE } }, failOn = '', env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-'));
  const log = join(dir, 'calls.log');
  writeFileSync(join(dir, 'release.json'), JSON.stringify(release));
  const tool = (name, body) => {
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  // curl -fsSL --retry 3 -o <out> <url>: release.json comes from the fixture, the bundle is any file.
  tool('curl', `out=$5; case "$6" in */release.json) cp "${dir}/release.json" "$out" ;; *) echo bundle > "$out" ;; esac`);
  tool('cosign', `[ -n "$FAIL_ON" ] && [[ "$*" == *"$FAIL_ON"* ]] && exit 1; exit 0`);
  tool('docker', 'exit 0');
  writeFileSync(join(dir, 'trusted_root.json'), '{}');
  const r = spawnSync('bash', [DEPLOY, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAIL_ON: failOn, SETPIECE_ETC: dir, ...env } });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  return { ...r, calls };
}

const cosignCalls = (calls) => calls.filter((c) => c.startsWith('cosign '));
const digestOf = (ref) => ref.split('@sha256:')[1];
const imageCall = (calls, ref) => cosignCalls(calls).find((c) => c.includes(`--digest ${digestOf(ref)}`));

test('a signed release verifies release.json and every image, and starts nothing yet', () => {
  const r = run(['1.0.0']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /release v1\.0\.0 verified: release\.json and 2 images/);
  assert.equal(cosignCalls(r.calls).length, 3);
  assert.ok(!r.calls.some((c) => c.startsWith('docker')));
});

test('release.json is verified against the exact platform-release identity at the tag', () => {
  const [blob] = cosignCalls(run(['v1.0.0-rc.1'], { release: { version: 'v1.0.0-rc.1', images: { IMAGE_INIT: INIT } } }).calls);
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
    assert.ok(!r.calls.some((c) => c.startsWith('docker')));
  });
}

test('refuses a release.json that names another version', () => {
  const r = run(['1.0.1']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /names version v1\.0\.0, not v1\.0\.1/);
});

test('refuses an image not named by digest', () => {
  const r = run(['1.0.0'], { release: { version: 'v1.0.0', images: { IMAGE_INIT: INIT, IMAGE_SAMPLE: 'ghcr.io/outer-pale/sample:latest' } } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /IMAGE_SAMPLE: .* is not an image by digest/);
});

test('refuses a release with no IMAGE_INIT', () => {
  const r = run(['1.0.0'], { release: { version: 'v1.0.0', images: { IMAGE_SAMPLE: SAMPLE } } });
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
    const r = run(['1.0.0'], { release: { version: 'v1.0.0', images: { IMAGE_INIT: INIT, [key]: SAMPLE } } });
    assert.equal(r.status, 1, key);
    assert.match(r.stderr, /names an image variable/);
    assert.ok(!r.calls.some((c) => c.startsWith('curl ') && c.includes(key)), `${key} was fetched`);
  }
});
