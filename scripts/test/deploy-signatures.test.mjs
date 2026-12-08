// scripts/deploy, part 1 (plan 07-07), checked against modelled signatures rather than a cosign that fails on a word.
// The stand-in cosign holds a certificate for each signed subject (the SAN identity, issuer and the GitHub workflow
// repository, ref and trigger extensions) and applies the pins scripts/deploy passes it the way cosign does: exact
// identity or an unanchored Go-style regexp, exact issuer, and each --certificate-github-workflow-* only when given.
// A subject with no certificate is unsigned. So a test passes only if deploy's pins really refuse the wrong signer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMIT, DEPLOY_SOURCE, TREE, deployRoot } from './deploy-root.mjs';

if (!existsSync(DEPLOY_SOURCE)) process.exit(77);

const d = (c) => c.repeat(64);
const INIT = `ghcr.io/outer-pale/setpiece-init@sha256:${d('f')}`;
const SAMPLE = `ghcr.io/outer-pale/sample@sha256:${d('b')}`;
const EDGE = `ghcr.io/outer-pale/edge-auth@sha256:${d('a')}`;
const REPO = 'Outer-Pale/set-piece-project';
const ISSUER = 'https://token.actions.githubusercontent.com';
const SETPIECE_WF = `https://github.com/${REPO}/.github/workflows`;
const CHASSIS_WF = 'https://github.com/Outer-Pale/chassis/.github/workflows/release.yml';
const TAG = 'v1.2.0';

const releaseCert = { identity: `${SETPIECE_WF}/platform-release.yml@refs/tags/${TAG}`, issuer: ISSUER, repository: REPO, ref: `refs/tags/${TAG}`, trigger: 'push' };
const serviceCert = (chassisTag) => ({ identity: `${CHASSIS_WF}@refs/tags/${chassisTag}`, issuer: ISSUER, repository: REPO, ref: 'refs/heads/main', trigger: 'push' });
const initCert = { identity: `${SETPIECE_WF}/init-image.yml@refs/heads/main`, issuer: ISSUER, repository: REPO, ref: 'refs/heads/main', trigger: 'push' };

// A good release: two services mid-upgrade, signed by different chassis tags (S6), and the init image.
const goodCerts = () => ({ blob: releaseCert, [SAMPLE]: serviceCert('v0.2.0'), [EDGE]: serviceCert('v0.1.4'), [INIT]: initCert });
const goodRelease = { version: TAG, commit: COMMIT, tree: TREE, images: { IMAGE_EDGE_AUTH: EDGE, IMAGE_INIT: INIT, IMAGE_SAMPLE: SAMPLE } };

const COSIGN = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.CALLS_LOG, 'cosign ' + args.join(' ') + '\\n');
const certs = JSON.parse(fs.readFileSync(process.env.CERTS, 'utf8'));
const sub = args[0];
const flags = {};
const positional = [];
for (let i = 1; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) {
    const eq = a.indexOf('=');
    if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
    else if (a === '--new-bundle-format') flags['new-bundle-format'] = 'true';
    else flags[a.slice(2)] = args[++i];
  } else positional.push(a);
}
const fail = (m) => { console.error('cosign stand-in: ' + m); process.exit(1); };
let cert;
// Only offline verification from bundles is modelled; an online \`cosign verify\` fails here.
if (flags['new-bundle-format'] !== 'true') fail('--trusted-root needs --new-bundle-format');
if (!flags.bundle || !fs.existsSync(flags.bundle)) fail('no bundle');
if (!flags['trusted-root'] || !fs.existsSync(flags['trusted-root'])) fail('no trusted root');
if (sub === 'verify-blob') {
  cert = certs.blob;
} else if (sub === 'verify-blob-attestation') {
  if (flags.type !== 'https://sigstore.dev/cosign/sign/v1') fail('predicate type');
  // The bundle's signed statement names one image digest; deploy must pass the digest release.json names.
  cert = Object.entries(certs).find(([k]) => k.endsWith('@sha256:' + flags.digest))?.[1];
} else fail('unknown subcommand ' + sub);
if (!cert) fail('no signature');
if (flags['certificate-identity'] === undefined && flags['certificate-identity-regexp'] === undefined) fail('keyless verify needs an identity');
if (flags['certificate-oidc-issuer'] === undefined && flags['certificate-oidc-issuer-regexp'] === undefined) fail('keyless verify needs an issuer');
if (flags['certificate-identity'] !== undefined && flags['certificate-identity'] !== cert.identity) fail('identity');
if (flags['certificate-identity-regexp'] !== undefined && !new RegExp(flags['certificate-identity-regexp']).test(cert.identity)) fail('identity regexp');
if (flags['certificate-oidc-issuer'] !== undefined && flags['certificate-oidc-issuer'] !== cert.issuer) fail('issuer');
if (flags['certificate-oidc-issuer-regexp'] !== undefined && !new RegExp(flags['certificate-oidc-issuer-regexp']).test(cert.issuer)) fail('issuer regexp');
if (flags['certificate-github-workflow-repository'] !== undefined && flags['certificate-github-workflow-repository'] !== cert.repository) fail('repository');
if (flags['certificate-github-workflow-ref'] !== undefined && flags['certificate-github-workflow-ref'] !== cert.ref) fail('ref');
if (flags['certificate-github-workflow-trigger'] !== undefined && flags['certificate-github-workflow-trigger'] !== cert.trigger) fail('trigger');
process.exit(0);
`;

function run({ certs = goodCerts(), release = goodRelease, fetchFails = false, version = '1.2.0', trustedRoot = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-sig-'));
  const log = join(dir, 'calls.log');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'release.json'), JSON.stringify(release));
  writeFileSync(join(dir, 'certs.json'), JSON.stringify(certs));
  if (trustedRoot) writeFileSync(join(dir, 'trusted_root.json'), '{}');
  const tool = (name, body) => {
    writeFileSync(join(dir, name), body);
    chmodSync(join(dir, name), 0o755);
  };
  tool('cosign', COSIGN);
  // curl: find -o <out> and the URL wherever they sit; a missing release is a 404 (curl -f exits 22).
  tool('curl', `#!/usr/bin/env bash
echo "curl $*" >> "${log}"
out= url=
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift 2 ;; http*) url=$1; shift ;; *) shift ;; esac; done
[ -n "${fetchFails ? '1' : ''}" ] && exit 22
case "$url" in */release.json) cp "${dir}/release.json" "$out" ;; *) echo '{"bundle":true}' > "$out" ;; esac
`);
  tool('docker', `#!/usr/bin/env bash\necho "docker $*" >> "${log}"\nexit 0\n`);
  const deploy = deployRoot(dir, dir, log);
  const r = spawnSync('bash', [deploy, version], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, CALLS_LOG: log, CERTS: join(dir, 'certs.json'), COMPOSE_FILE: '', SETPIECE_ETC: dir },
  });
  const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  return { ...r, calls };
}

const startedNothing = (r) => assert.ok(!r.calls.some((c) => /^(docker|git|up) /.test(c)), r.calls.join('\n'));
const refused = (r) => {
  assert.notEqual(r.status, 0, `deploy accepted it:\n${r.stdout}\n${r.stderr}`);
  startedNothing(r);
};

test('deploy-sig: a correctly signed release mid chassis upgrade (two chassis tags) is accepted', () => {
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  for (const img of [INIT, SAMPLE, EDGE]) {
    const digest = img.split('@sha256:')[1];
    assert.ok(r.calls.some((c) => c.startsWith('cosign verify-blob-attestation ') && c.includes(`--digest ${digest}`)), `${img} was not verified`);
  }
  assert.ok(r.calls.some((c) => c.startsWith('up ')), 'an accepted release was not brought up');
});

test('deploy-sig: release.json signed by platform-release.yml in another repository is refused', () => {
  const foreign = 'Stranger/set-piece-project';
  const certs = { ...goodCerts(), blob: { ...releaseCert, identity: `https://github.com/${foreign}/.github/workflows/platform-release.yml@refs/tags/${TAG}`, repository: foreign } };
  refused(run({ certs }));
});

test('deploy-sig: release.json signed by platform-release.yml but not at refs/tags/v<version> is refused', () => {
  const certs = { ...goodCerts(), blob: { ...releaseCert, identity: `${SETPIECE_WF}/platform-release.yml@refs/heads/main`, ref: 'refs/heads/main' } };
  refused(run({ certs }));
});

test('deploy-sig: a service image built by chassis release.yml but called from another repository is refused', () => {
  const certs = { ...goodCerts(), [SAMPLE]: { ...serviceCert('v0.2.0'), repository: 'Outer-Pale/some-app' } };
  refused(run({ certs }));
});

test('deploy-sig: an init image signed by the chassis workflow is refused', () => {
  const certs = { ...goodCerts(), [INIT]: serviceCert('v0.2.0') };
  refused(run({ certs }));
});

test('deploy-sig: a service image signed by Setpiece init-image.yml instead of the chassis workflow is refused', () => {
  const certs = { ...goodCerts(), [SAMPLE]: initCert };
  refused(run({ certs }));
});

test('deploy-sig: a service image from a branch, a non-push trigger, another issuer or a non-tag chassis ref is refused', () => {
  for (const bad of [
    { ref: 'refs/heads/feature-x' },
    { trigger: 'workflow_dispatch' },
    { issuer: 'https://gitlab.example.com' },
    { identity: `${CHASSIS_WF}@refs/heads/main` },
    { identity: `https://github.com/Outer-Pale/chassis-fork/.github/workflows/release.yml@refs/tags/v0.2.0` },
  ]) {
    const certs = { ...goodCerts(), [SAMPLE]: { ...serviceCert('v0.2.0'), ...bad } };
    const r = run({ certs });
    assert.notEqual(r.status, 0, `accepted a service image with ${JSON.stringify(bad)}`);
    startedNothing(r);
  }
});

test('deploy-sig: a release that cannot be fetched stops before any verification', () => {
  const r = run({ fetchFails: true });
  refused(r);
  assert.ok(!r.calls.some((c) => c.startsWith('cosign ')), r.calls.join('\n'));
  assert.ok(r.stderr.length > 0, 'deploy failed silently');
});

test('deploy-sig: with no cached trusted root it stops before fetching anything', () => {
  const r = run({ trustedRoot: false });
  refused(r);
  assert.match(r.stderr, /scripts\/deploy --init/);
  assert.deepEqual(r.calls, []);
});
