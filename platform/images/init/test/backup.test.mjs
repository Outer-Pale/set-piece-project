import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// backup.sh with stand-ins for the tools that reach Postgres, the bucket and the Collector. The real ones, and the
// restore, run in the coolify workflow's restore drill (.github/backup-drill).
const script = join(import.meta.dirname, '..', 'backup.sh');
const stamp = (ms) => `setpiece-${new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '')}-7.tar.age`;

function setup({ stored = [], env = {}, stubs = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'backup-'));
  const bin = join(dir, 'bin');
  const bucket = join(dir, 'bucket');
  const secrets = join(dir, 'secrets');
  for (const d of [bin, bucket, secrets]) mkdirSync(d);
  for (const n of stored) writeFileSync(join(bucket, n), 'x');
  writeFileSync(join(secrets, 'backup_s3_access_key_id'), 'id');
  writeFileSync(join(secrets, 'backup_s3_secret_access_key'), 'KEY_MARKER');
  const all = {
    rclone: `case $1 in lsf) ls "${bucket}" ;; copyto) cp "$2" "${bucket}/\${3##*/}" ;; esac`,
    psql: 'echo "7 1 0/0 "',
    pg_basebackup: 'while [ $# -gt 0 ]; do [ "$1" != -D ] || mkdir "$2"; shift; done',
    age: 'cat > "$4"',
    curl: `cat >> "${dir}/metrics"; echo >> "${dir}/metrics"`,
    ...stubs,
  };
  for (const [n, body] of Object.entries(all)) {
    writeFileSync(join(bin, n), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, n), 0o755);
  }
  return {
    dir,
    stored: () => spawnSync('ls', [bucket], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean),
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, SECRETS_DIR: secrets, TMPDIR: dir, BACKUP_POLL_S: '1',
      BACKUP_S3_ENDPOINT: 'http://store', BACKUP_S3_BUCKET: 'b', BACKUP_AGE_RECIPIENT: 'age1x', ...env,
    },
  };
}
const run = (s, ...args) => spawnSync('bash', [script, ...args], { env: s.env, encoding: 'utf8' });

/** The loop's report of its two gauges, by name: the first, or the one after `skip` others. */
async function firstReport(s, skip = 0) {
  const child = spawn(script, [], { env: s.env, detached: true, stdio: 'ignore' });
  try {
    const file = join(s.dir, 'metrics');
    const lines = () => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
    for (let i = 0; i < 100 && lines().length <= skip; i++) await new Promise((r) => setTimeout(r, 100));
    const sent = JSON.parse(lines()[skip]);
    return Object.fromEntries(sent.resourceMetrics[0].scopeMetrics[0].metrics.map((m) => [m.name, Number(m.gauge.dataPoints[0].asInt)]));
  } finally {
    process.kill(-child.pid, 'SIGKILL');
  }
}

test('now uploads one backup named by its time', () => {
  const s = setup();
  const r = run(s, 'now');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(s.stored().length, 1);
  assert.match(s.stored()[0], /^setpiece-\d{8}T\d{6}Z-7\.tar\.age$/);
  assert.doesNotMatch(r.stdout + r.stderr, /KEY_MARKER/);
});

test('a step that fails leaves nothing in the bucket', () => {
  for (const [tool, message] of [['pg_basebackup', /FAIL pg_basebackup/], ['age', /FAIL encrypting/]]) {
    const s = setup({ stubs: { [tool]: 'exit 1' } });
    const r = run(s, 'now');
    assert.equal(r.status, 1);
    assert.match(r.stderr, message);
    assert.deepEqual(s.stored(), []);
  }
});

test('a missing setting is named', () => {
  const r = run(setup({ env: { BACKUP_S3_BUCKET: '' } }), 'now');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not set: BACKUP_S3_BUCKET/);
});

test('a platform with other databases than the newest backup uploads nothing', () => {
  const real = 'setpiece-20261225T020000Z-8.tar.age';
  const s = setup({ stored: ['setpiece-20261224T020000Z-7.tar.age', real] });
  const r = run(s, 'now');
  assert.equal(r.status, 1);
  assert.match(r.stderr, new RegExp(`other databases \\(${real}\\)`));
  assert.equal(s.stored().length, 2);
});

test('a bucket that cannot be listed gets no upload', () => {
  const s = setup({ stubs: { rclone: 'exit 1' } });
  const r = run(s, 'now');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /FAIL listing the bucket/);
});

test('the unencrypted copies go, those of a killed backup too', () => {
  const s = setup();
  mkdirSync(join(s.dir, 'backup/secrets'), { recursive: true });
  assert.equal(run(s, 'now').status, 0);
  assert.ok(!existsSync(join(s.dir, 'backup')));
});

test('the loop makes up a missed night, and leaves a fresh backup alone', async () => {
  const old = setup({ stored: [stamp(Date.now() - 48 * 3600e3)] });
  const made = await firstReport(old);
  assert.equal(old.stored().length, 2);
  assert.equal(made['setpiece.backup.failed'], 0);
  assert.ok(Date.now() / 1000 - made['setpiece.backup.last_success'] < 60);

  const fresh = setup({ stored: [stamp(Date.now())] });
  assert.equal((await firstReport(fresh))['setpiece.backup.failed'], 0);
  assert.equal(fresh.stored().length, 1);
});

test('the loop reports a failed backup, an unreachable bucket and a half-done set-up, with the last good time', async () => {
  const last = Date.now() - 48 * 3600e3;
  const failed = await firstReport(setup({ stored: [stamp(last)], stubs: { pg_basebackup: 'exit 1' } }));
  assert.deepEqual(failed, { 'setpiece.backup.failed': 1, 'setpiece.backup.last_success': Math.floor(last / 1000) });
  assert.deepEqual(await firstReport(setup({ stubs: { rclone: 'exit 1' } })), { 'setpiece.backup.failed': 1 });
  assert.deepEqual(await firstReport(setup({ env: { BACKUP_AGE_RECIPIENT: '' } })), { 'setpiece.backup.failed': 1 });
});

test('not set up: it says so and reports nothing', () => {
  const s = setup({ env: { BACKUP_S3_ENDPOINT: '', BACKUP_S3_BUCKET: '', BACKUP_AGE_RECIPIENT: '' }, stubs: { sleep: 'exit 0' } });
  const r = run(s);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /NO BACKUPS ARE MADE/);
  assert.ok(!existsSync(join(s.dir, 'metrics')));
});

test('the loop does not take another platform\'s fresh backup for its own', async () => {
  const s = setup({ stored: [stamp(Date.now()).replace('-7.', '-8.')] });
  assert.deepEqual(await firstReport(s), { 'setpiece.backup.failed': 1 });
  assert.equal(s.stored().length, 1);
});

test('the loop goes on reporting while an attempt hangs', async () => {
  const last = Date.now() - 48 * 3600e3;
  const s = setup({ stored: [stamp(last)], stubs: { pg_basebackup: 'exec sleep 60' } });
  assert.deepEqual(await firstReport(s, 1), { 'setpiece.backup.failed': 0, 'setpiece.backup.last_success': Math.floor(last / 1000) });
});
