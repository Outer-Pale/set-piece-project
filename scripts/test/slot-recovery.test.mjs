import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', 'slot-recovery');
const fake = join(here, 'fixtures', 'fake-compose');

const RUNNING = '{"connector":{"state":"RUNNING"},"tasks":[{"id":0,"state":"RUNNING"}]}';
const STOPPED = '{"connector":{"state":"STOPPED"},"tasks":[]}';

// run(args, table): table is [substring, stdout, exitCode?] rows for the fake Compose.
function run(args, table, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'slotrec-'));
  const log = join(dir, 'log');
  const tab = join(dir, 'table');
  writeFileSync(log, '');
  writeFileSync(tab, table.map((r) => r.join('\t')).join('\n') + '\n');
  const r = spawnSync(script, args, {
    encoding: 'utf8',
    env: {
      ...process.env,
      COMPOSE: fake,
      FAKE_COMPOSE_LOG: log,
      FAKE_COMPOSE_SCRIPT: tab,
      SLOT_RECOVERY_POLL_INTERVAL: '0',
      SLOT_RECOVERY_POLL_MAX: '3',
      ...env,
    },
  });
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  rmSync(dir, { recursive: true, force: true });
  return { ...r, calls };
}

// The index of the first call containing every given text; -1 when none.
const at = (calls, ...texts) => calls.findIndex((c) => texts.every((t) => c.includes(t)));

const lostTable = (svc = 'sample', db = 'sample') => [
  ['wal_status', 'lost|wal_removed\n'],
  [`connectors/cdc-${svc}/stop`, ''],
  [`connectors/cdc-${svc}/status`, STOPPED],
  ['pg_drop_replication_slot', 'x\n'],
  ['-X DELETE', '204'],
  [`connectors/cdc-${svc}/resume`, ''],
  [`connectors/cdc-${svc}/status`, RUNNING],
];

test('slot-recovery: four steps in order', () => {
  const r = run(['sample'], lostTable());
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /PASS slot recovery sample/);
  const stop = at(r.calls, '-X PUT', 'cdc-sample/stop');
  const drop = at(r.calls, "pg_drop_replication_slot('cdc_sample')");
  const del = at(r.calls, '-X DELETE', 'cdc-sample/offsets');
  const resume = at(r.calls, '-X PUT', 'cdc-sample/resume');
  assert.ok(stop >= 0 && drop > stop && del > drop && resume > del, JSON.stringify([stop, drop, del, resume]));
  assert.equal(at(r.calls, 'cdc-sample/status') > stop, true);
  for (const c of r.calls) assert.match(c, /^exec -T (connect curl|postgres sh)/);
});

test('healthy slot refused', () => {
  const r = run(['sample'], [['wal_status', 'reserved|\n']]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not lost/);
  assert.equal(at(r.calls, 'connect'), -1);
  assert.equal(at(r.calls, 'pg_drop_replication_slot'), -1);
});

test('--force on a healthy slot', () => {
  const t = lostTable();
  t[0] = ['wal_status', 'reserved|\n'];
  const r = run(['sample', '--force'], t);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(at(r.calls, 'pg_drop_replication_slot') > at(r.calls, 'cdc-sample/stop'));
  assert.ok(at(r.calls, 'cdc-sample/resume') > at(r.calls, '-X DELETE'));
});

test('absent slot skips the drop', () => {
  const t = lostTable();
  t[0] = ['wal_status', ''];
  const r = run(['sample'], t);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(at(r.calls, 'pg_drop_replication_slot'), -1);
  assert.ok(at(r.calls, 'cdc-sample/resume') > at(r.calls, '-X DELETE'));
});

test('offsets refused', () => {
  const t = lostTable();
  t[4] = ['-X DELETE', '400'];
  const r = run(['sample'], t);
  assert.equal(r.status, 3);
  assert.match(r.stderr, /Fallback/);
  assert.equal(at(r.calls, 'resume'), -1);
  assert.equal(r.calls.filter((c) => c.includes('pg_drop_replication_slot')).length, 1);
});

test('stop that never reaches STOPPED exits 4 without dropping the slot', () => {
  const t = lostTable();
  t[2] = ['cdc-sample/status', RUNNING];
  const r = run(['sample'], t);
  assert.equal(r.status, 4);
  assert.equal(at(r.calls, 'pg_drop_replication_slot'), -1);
});

test('--dry-run', () => {
  const r = run(['sample', '--dry-run'], []);
  assert.equal(r.status, 0);
  assert.deepEqual(r.calls, []);
  assert.equal(r.stdout.split('\n').filter((l) => /^[1-4]\. /.test(l)).length, 4);
});

test('hyphenated', () => {
  const r = run(['sample-peer'], lostTable('sample-peer'));
  assert.equal(r.status, 0, r.stderr);
  assert.ok(at(r.calls, "slot_name = 'cdc_sample_peer'") >= 0);
  assert.ok(at(r.calls, "pg_drop_replication_slot('cdc_sample_peer')") >= 0);
  assert.ok(at(r.calls, 'connectors/cdc-sample-peer/stop') >= 0);
});

test('usage errors', () => {
  assert.equal(run([], []).status, 2);
  assert.equal(run(['Bad_Name'], []).status, 2);
  assert.equal(run(['a', 'b'], []).status, 2);
  assert.equal(run(['a', '--bogus'], []).status, 2);
  const h = run(['--help'], []);
  assert.equal(h.status, 0);
  assert.match(h.stdout, /--dry-run/);
  assert.match(h.stdout, /--force/);
});

test('override', () => {
  const p = join(here, '..', '..', 'platform', 'chain', 'overrides', 'slot-test.yaml');
  assert.ok(existsSync(p));
  const text = readFileSync(p, 'utf8');
  const py = spawnSync('python3', ['-I', '-c', 'import sys,yaml,json;print(json.dumps(yaml.safe_load(sys.stdin)))'], { input: text, encoding: 'utf8' });
  assert.equal(py.status, 0, py.stderr);
  const doc = JSON.parse(py.stdout);
  assert.deepEqual(Object.keys(doc), ['services']);
  assert.deepEqual(Object.keys(doc.services), ['postgres']);
  assert.deepEqual(Object.keys(doc.services.postgres), ['command']);
  const cmd = doc.services.postgres.command.join(' ');
  assert.match(cmd, /max_slot_wal_keep_size=64MB/);
  assert.match(cmd, /wal_level=logical/);
});

test('scripts/up never references the test override', () => {
  const up = join(here, '..', 'up');
  if (existsSync(up)) assert.ok(!readFileSync(up, 'utf8').includes('slot-test.yaml'));
});
