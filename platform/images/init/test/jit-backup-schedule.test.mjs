import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// backup.sh's loop over a day or more, on a clock that only its own `sleep` moves (docs/runbooks/backup-restore.md:
// a backup every night after 02:00 UTC, and a failed one tried again after 30 minutes).
const script = join(import.meta.dirname, '..', 'backup.sh');
const at = (iso) => Date.parse(iso) / 1000;

/** Runs the loop from `from` until `to`, looking every 30 minutes. Returns the stored names and what it reported. */
function days({ from, to, stored, lsf = '' }) {
  const dir = mkdtempSync(join(tmpdir(), 'jit-backup-clock-'));
  try {
    const p = (n) => join(dir, n);
    for (const d of ['bin', 'bucket', 'secrets']) mkdirSync(p(d));
    writeFileSync(p('bucket/' + stored), 'x');
    writeFileSync(p('clock'), String(at(from)));
    writeFileSync(p('reports'), '');
    writeFileSync(p('secrets/backup_s3_access_key_id'), 'id');
    writeFileSync(p('secrets/backup_s3_secret_access_key'), 'key');
    const realDate = spawnSync('bash', ['-c', 'type -P date'], { encoding: 'utf8' }).stdout.trim();
    const realSleep = spawnSync('bash', ['-c', 'type -P sleep'], { encoding: 'utf8' }).stdout.trim();
    const stubs = {
      date: `exec ${realDate} -d "@$(cat "${p('clock')}")" "$@"`,
      sleep: `while pgrep -P "$PPID" -x timeout > /dev/null; do ${realSleep} 0.02; done; t=$(($(cat "${p('clock')}") + $1)); echo "$t" > "${p('clock')}"; [ "$t" -le ${at(to)} ] || kill -TERM "$PPID"`,
      rclone: `case $1 in
  lsf) ${lsf.replaceAll('@DIR@', dir)}
    ls "${p('bucket')}" ;;
  copyto) cp "$2" "${p('bucket')}/\${3##*/}"; touch "${p('uploaded')}" ;;
esac`,
      pg_basebackup: 'while [ $# -gt 0 ]; do [ "$1" != -D ] || { mkdir "$2"; echo \'"System-Identifier": 7,\' > "$2/backup_manifest"; }; shift; done',
      age: 'while [ $# -gt 0 ]; do [ "$1" != -o ] || out=$2; shift; done; cat > "$out"',
      curl: `cat >> "${p('reports')}"; echo >> "${p('reports')}"`,
    };
    for (const [n, body] of Object.entries(stubs)) {
      writeFileSync(p('bin/' + n), `#!/usr/bin/env bash\n${body}\n`);
      chmodSync(p('bin/' + n), 0o755);
    }
    const r = spawnSync('bash', [script], {
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env, TMPDIR: dir, PATH: `${p('bin')}:${process.env.PATH}`, SECRETS_DIR: p('secrets'), BACKUP_POLL_S: '1800',
        BACKUP_S3_ENDPOINT: 'http://store', BACKUP_S3_BUCKET: 'b', BACKUP_AGE_RECIPIENT: 'age1x',
      },
    });
    assert.ok(!r.error, `the loop did not reach the end of the clock: ${r.error}`);
    const reports = readFileSync(p('reports'), 'utf8').split('\n').filter(Boolean).map((l) =>
      Object.fromEntries(JSON.parse(l).resourceMetrics[0].scopeMetrics[0].metrics.map((m) => [m.name, Number(m.gauge.dataPoints[0].asInt)])));
    assert.ok(reports.length > 0, `no report; the loop printed: ${r.stdout}${r.stderr}`);
    return { names: readdirSync(p('bucket')).sort(), reports, out: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('jit-backup-nightly: one backup a night, at 02:00 UTC and not before', () => {
  const r = days({ from: '2026-12-25T01:00:00Z', to: '2026-12-27T01:45:00Z', stored: 'setpiece-20261224T020003Z-7.tar.age' });
  assert.deepEqual(r.names, [
    'setpiece-20261224T020003Z-7.tar.age',
    'setpiece-20261225T020000Z-7.tar.age',
    'setpiece-20261226T020000Z-7.tar.age',
  ], r.out);
  assert.ok(r.reports.every((m) => m['setpiece.backup.failed'] === 0), r.out);
});

test('jit-backup-listing-blip: the bucket failing one listing after an upload does not end the nightly backups', () => {
  const r = days({
    from: '2026-12-25T02:00:00Z',
    to: '2026-12-26T04:00:00Z',
    stored: 'setpiece-20261223T020000Z-7.tar.age',
    // The first listing after the first upload fails, once.
    lsf: 'if [ -e "@DIR@/uploaded" ] && [ ! -e "@DIR@/blipped" ]; then touch "@DIR@/blipped"; exit 1; fi',
  });
  assert.ok(r.names.some((n) => n.startsWith('setpiece-20261226T')), `no backup the next night; stored: ${r.names}\n${r.out.slice(0, 2000)}`);
  const last = r.reports.at(-1);
  assert.equal(last['setpiece.backup.failed'], 0, 'still reported as failed a day later');
  assert.ok(last['setpiece.backup.last_success'] >= at('2026-12-26T02:00:00Z'));
});
