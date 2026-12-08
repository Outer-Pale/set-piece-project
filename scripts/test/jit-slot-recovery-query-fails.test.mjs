import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// When the runbook cannot read the slot's state (Postgres down, wrong superuser secret), it must stop before step 1.
// Treating the failed query as "slot absent" would stop the connector and delete its offsets on a slot that may still be
// healthy, forcing a full re-snapshot (design-checkpoint 4.2 "Recovery when the slot is invalidated").
const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', 'slot-recovery');
const fake = join(here, 'fixtures', 'fake-compose');
const jq = spawnSync('sh', ['-c', 'command -v jq'], { encoding: 'utf8' }).status === 0;

test('slot-recovery: a failed slot-state query exits non-zero without touching Connect or the slot', { skip: !jq && 'jq is not installed' }, () => {
  if (!existsSync(script) || !existsSync(fake)) process.exit(77);
  const dir = mkdtempSync(join(tmpdir(), 'slotrec-q-'));
  const log = join(dir, 'log');
  const tab = join(dir, 'table');
  writeFileSync(log, '');
  // The slot query fails; every Connect call would succeed, so only the script's own check can stop it.
  writeFileSync(
    tab,
    [
      ['wal_status', 'psql: error: connection refused\n', '2'],
      ['connectors/cdc-sample/stop', ''],
      ['connectors/cdc-sample/status', '{"connector":{"state":"STOPPED"},"tasks":[]}'],
      ['-X DELETE', '204'],
      ['connectors/cdc-sample/resume', ''],
    ]
      .map((r) => r.join('\t'))
      .join('\n') + '\n',
  );
  const r = spawnSync(script, ['sample'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      COMPOSE: fake,
      FAKE_COMPOSE_LOG: log,
      FAKE_COMPOSE_SCRIPT: tab,
      SLOT_RECOVERY_POLL_INTERVAL: '0',
      SLOT_RECOVERY_POLL_MAX: '2',
    },
  });
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  rmSync(dir, { recursive: true, force: true });
  assert.notEqual(r.status, 0, r.stdout);
  assert.doesNotMatch(r.stdout, /PASS/);
  assert.equal(calls.filter((c) => c.includes('connect curl')).length, 0, calls.join('\n'));
  assert.equal(calls.filter((c) => c.includes('pg_drop_replication_slot')).length, 0, calls.join('\n'));
});
