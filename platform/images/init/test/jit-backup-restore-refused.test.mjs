import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// `backup.sh restore` on folders in place of its volumes, with real tar and stand-ins for age, rclone and
// pg_verifybackup. "It decrypts and checks the whole backup first. Only then does it replace the databases and
// secrets/ and empty Kafka" (docs/runbooks/backup-restore.md).
const script = join(import.meta.dirname, '..', 'backup.sh');
const KEY = 'AGE-SECRET-KEY-1GOOD';

function write(root, files) {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(root, f, '..'), { recursive: true });
    writeFileSync(join(root, f), text);
  }
}
function tree(root) {
  return Object.fromEntries(readdirSync(root, { recursive: true }).sort().map((f) => {
    const s = statSync(join(root, f));
    return [f, s.isDirectory() ? '<dir>' : readFileSync(join(root, f), 'utf8')];
  }));
}
function sh(cmd, cwd) {
  const r = spawnSync('bash', ['-ec', cmd], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

function server(t, spoil = '') {
  const dir = mkdtempSync(join(tmpdir(), 'jit-restore-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // What the server has now.
  write(join(dir, 'now'), {
    'pgvol/18/docker/PG_VERSION': '18\n', 'pgvol/18/docker/base/old': 'old rows',
    'lgtm/grafana/data/grafana.db': 'old admin', 'lgtm/loki/logs': 'kept', 'secrets/grafana_admin_password': 'old',
    'kafka/topic-0/log': 'old records', 'kafka/.lock': '',
    'secrets/postgres_password': 'old', 'secrets/only_now': 'old', 'secrets/.hidden': 'old',
    'secrets/backup_s3_access_key_id': 'id', 'secrets/backup_s3_secret_access_key': 'BUCKET_KEY',
  });
  // The backup, in the shape `backup.sh now` makes.
  write(join(dir, 'made'), {
    'data/PG_VERSION': '18\n', 'data/base/new': 'new rows', 'wal/000000010000000000000001': 'wal',
    'out/pg/backup_manifest': '{}', 'out/secrets/postgres_password': 'new', 'out/secrets/kong_tls.key': 'new key',
    'out/secrets/grafana_admin_password': 'new',
  });
  mkdirSync(join(dir, 'made/data/pg_wal'));
  sh(`tar -C data -czf out/pg/base.tar.gz . ; tar -C wal -czf out/pg/pg_wal.tar.gz . ; ${spoil || ':'}
    tar -C out -cf ../backup.age pg secrets`, join(dir, 'made'));

  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const stubs = {
    age: `IFS= read -r k; [ "$k" = "${KEY}" ] || { echo "no identity matched" >&2; exit 1; }
while [ $# -gt 0 ]; do [ "$1" != -o ] || out=$2; in=$1; shift; done; cat "$in" > "$out"`,
    rclone: `case $1 in lsf) echo setpiece-20261225T020000Z-7.tar.age ;;
  copyto) case $2 in */setpiece-20261225T020000Z-7.tar.age) cp "${dir}/backup.age" "$3" ;; *) echo "not found" >&2; exit 3 ;; esac ;; esac`,
    pg_verifybackup: `[ ! -e "${dir}/mismatch" ]`,
  };
  for (const [n, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, n), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, n), 0o755);
  }
  // The container's fixed mount points, as folders of this test.
  const copy = join(dir, 'backup.sh');
  writeFileSync(copy, readFileSync(script, 'utf8').replaceAll('/pgvol', join(dir, 'now/pgvol')).replaceAll('/kafka', join(dir, 'now/kafka')).replaceAll('/lgtm', join(dir, 'now/lgtm')));
  assert.doesNotMatch(readFileSync(copy, 'utf8'), /[\s"]\/(pgvol|kafka|lgtm)\b/);
  return {
    dir,
    restore: (from, key = `${KEY}\n`) => spawnSync('bash', [copy, 'restore', from], {
      input: key, encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SECRETS_DIR: join(dir, 'now/secrets'), BACKUP_S3_ENDPOINT: 'http://store', BACKUP_S3_BUCKET: 'b' },
    }),
    state: () => tree(join(dir, 'now')),
  };
}

test('jit-restore-refused: a backup that fails any check changes no database, secret or Kafka record', (t) => {
  const cases = {
    'another key': { key: 'AGE-SECRET-KEY-1OTHER\n' },
    'no key': { key: '' },
    'a name not in the bucket': { from: 'setpiece-20200101T000000Z-7.tar.age' },
    'a cut-short archive': { after: (s) => sh('head -c 700 backup.age > cut; mv cut backup.age', s.dir) },
    'damaged databases': { spoil: 'head -c 40 out/pg/base.tar.gz > x; mv x out/pg/base.tar.gz' },
    'no WAL': { spoil: 'rm out/pg/pg_wal.tar.gz' },
    'databases that do not match the manifest': { after: (s) => writeFileSync(join(s.dir, 'mismatch'), '') },
    'no secrets': { spoil: 'rm out/secrets/*' },
    'an empty superuser password': { spoil: ': > out/secrets/postgres_password' },
  };
  for (const [what, c] of Object.entries(cases)) {
    const s = server(t, c.spoil);
    c.after?.(s);
    const before = s.state();
    const r = s.restore(c.from ?? 'latest', c.key);
    assert.notEqual(r.status, 0, `${what}: accepted`);
    assert.notEqual(r.stderr, '', `${what}: refused without saying why`);
    assert.deepEqual(s.state(), before, `${what}: something was changed`);
    assert.doesNotMatch(r.stdout + r.stderr, /AGE-SECRET-KEY|BUCKET_KEY/, `${what}: a secret was printed`);
  }

  // The same backup unspoiled goes in whole, over what an interrupted restore left behind, with nothing old kept.
  const s = server(t);
  write(join(s.dir, 'now/pgvol/.restore'), { 'data/base/half': 'half' });
  const r = s.restore('latest');
  assert.equal(r.status, 0, r.stderr);
  const state = s.state();
  assert.deepEqual(Object.keys(state).filter((f) => state[f] !== '<dir>'), [
    'lgtm/loki/logs', 'pgvol/18/docker/PG_VERSION', 'pgvol/18/docker/base/new', 'pgvol/18/docker/pg_wal/000000010000000000000001',
    'secrets/grafana_admin_password', 'secrets/kong_tls.key', 'secrets/postgres_password',
  ].sort());
  assert.equal(state['secrets/postgres_password'], 'new');
  assert.ok(existsSync(join(s.dir, 'now/kafka')));
});
