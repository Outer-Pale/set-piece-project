// scripts/host-run: the three things every run on harry-msi-server needed (Kong on 8443 because Tailscale holds 443,
// the packages token for the private setpiece-init image, cosign). The real script, copied into a throwaway checkout,
// with a stand-in docker and cosign on PATH and a stand-in command that records what it was given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = resolve(fileURLToPath(import.meta.url), '../../host-run');

const script = (file, body) => {
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
};

function host({ token = 'tok-123', cosign = true, dotenv } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'host-run-'));
  const repo = join(dir, 'repo');
  const home = join(dir, 'home');
  const bin = join(dir, 'bin');
  const log = join(dir, 'calls.log');
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  mkdirSync(join(home, '.config/setpiece'), { recursive: true });
  mkdirSync(bin);
  // Only these tools on PATH, so a cosign installed on the machine running the tests is not found.
  for (const tool of ['bash', 'dirname', 'cat', 'awk', 'sed']) {
    const at = spawnSync('bash', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();
    symlinkSync(at, join(bin, tool));
  }
  copyFileSync(SOURCE, join(repo, 'scripts/host-run'));
  chmodSync(join(repo, 'scripts/host-run'), 0o755);
  script(join(repo, 'scripts/up'), `echo "up $* port=\${KONG_PUBLISH_PORT:-} url=\${PUBLIC_URL:-} tokenfile=\${SETPIECE_PACKAGES_TOKEN_FILE:-}" >> "${log}"`);
  script(join(bin, 'docker'), `echo "docker $* stdin=$(cat)" >> "${log}"`);
  if (cosign) script(join(bin, 'cosign'), 'exit 0');
  if (token !== null) writeFileSync(join(home, '.config/setpiece/packages-token'), token);
  if (dotenv !== undefined) writeFileSync(join(repo, '.env'), dotenv);
  const run = (args, env = {}) => {
    const r = spawnSync(join(repo, 'scripts/host-run'), args, {
      encoding: 'utf8',
      env: { PATH: bin, HOME: home, ...env },
    });
    return { ...r, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' };
  };
  return { run, home };
}

test('defaults Kong to 8443, logs in to ghcr.io with the token on stdin, then runs the command', () => {
  const { run, home } = host();
  const r = run(['scripts/up', '--dev']);
  assert.equal(r.status, 0, r.stderr);
  const [login, up] = r.calls.trim().split('\n');
  assert.equal(login, 'docker login ghcr.io --username setpiece --password-stdin stdin=tok-123');
  assert.equal(up, `up --dev port=8443 url=https://localhost:8443 tokenfile=${home}/.config/setpiece/packages-token`);
});

test('keeps a port and URL set in the shell', () => {
  const r = host().run(['scripts/up'], { KONG_PUBLISH_PORT: '9443', PUBLIC_URL: 'https://msi:9443' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /^up  port=9443 url=https:\/\/msi:9443 /m);
});

test('leaves the port and URL to .env when .env sets them', () => {
  const r = host({ dotenv: 'KONG_PUBLISH_PORT=7443\nPUBLIC_URL=https://msi:7443\n' }).run(['scripts/up']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /^up  port= url= /m);
});

test('refuses without a packages token, before anything runs', () => {
  for (const token of [null, '']) {
    const r = host({ token }).run(['scripts/up']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /packages-token/);
    assert.equal(r.calls, '');
  }
});

test('refuses without cosign, before anything runs', () => {
  const r = host({ cosign: false }).run(['scripts/up']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /cosign/);
  assert.equal(r.calls, '');
});

test('finds cosign in ~/.local/bin', () => {
  const h = host({ cosign: false });
  mkdirSync(join(h.home, '.local/bin'), { recursive: true });
  script(join(h.home, '.local/bin/cosign'), 'exit 0');
  const r = h.run(['scripts/up']);
  assert.equal(r.status, 0, r.stderr);
});

test('needs a command', () => {
  const r = host().run([]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Usage/);
  assert.equal(r.calls, '');
});

test('defaults only what is unset: the port when .env sets only the URL', () => {
  const r = host({ dotenv: 'PUBLIC_URL=https://msi:8443\n' }).run(['scripts/up']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /^up  port=8443 url= /m);
});

test('defaults the URL to the port .env sets', () => {
  const r = host({ dotenv: 'KONG_PUBLISH_PORT=7443\n' }).run(['scripts/up']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /^up  port= url=https:\/\/localhost:7443 /m);
});

test('an empty value in .env counts as unset, as scripts/up reads it', () => {
  const r = host({ dotenv: 'KONG_PUBLISH_PORT=\nPUBLIC_URL=\n' }).run(['scripts/up']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /^up  port=8443 url=https:\/\/localhost:8443 /m);
});
