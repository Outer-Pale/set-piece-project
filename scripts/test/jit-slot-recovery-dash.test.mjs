import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// 04-37 found that the script slot-recovery hands to `sh -c` inside the postgres container used a bash-only
// expansion that dash (the image's sh) rejects. The other tests' fake Compose never runs that inner script; this
// one does, under dash, with a fake psql on PATH, so the argument passing is checked as the container would see it.
const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', 'slot-recovery');
const dash = ['/usr/bin/dash', '/bin/dash'].find((p) => existsSync(p));

const RUNNING = '{"connector":{"state":"RUNNING"},"tasks":[{"id":0,"state":"RUNNING"}]}';
const STOPPED = '{"connector":{"state":"STOPPED"},"tasks":[]}';

test('slot-recovery: the postgres-side script runs under dash and hands psql its arguments and password', { skip: !dash && 'dash is not installed' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'slotrec-dash-'));
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const secret = join(dir, 'su-secret');
    writeFileSync(secret, 'pw-from-file');
    const psqlLog = join(dir, 'psql.log');
    writeFileSync(psqlLog, '');
    writeFileSync(
      join(bin, 'psql'),
      `#!/bin/sh
printf '%s|%s\\n' "$PGPASSWORD" "$*" >>"${psqlLog}"
case "$*" in
  *wal_status*) printf 'lost|wal_removed\\n' ;;
  *) printf 'x\\n' ;;
esac
`,
    );
    chmodSync(join(bin, 'psql'), 0o755);
    const resumed = join(dir, 'resumed');
    const compose = join(dir, 'compose');
    writeFileSync(
      compose,
      `#!/usr/bin/env bash
set -euo pipefail
if [ "$1" = exec ] && [ "$2" = -T ] && [ "$3" = postgres ]; then
  shift 3
  [ "$1" = sh ] && shift
  exec ${dash} "$@"
fi
if [ "$1" = exec ] && [ "$2" = -T ] && [ "$3" = connect ]; then
  a="$*"
  case "$a" in
    */status*) if [ -e "${resumed}" ]; then printf '%s' '${RUNNING}'; else printf '%s' '${STOPPED}'; fi ;;
    */resume*) touch "${resumed}" ;;
    *"-X DELETE"*) printf 204 ;;
  esac
  exit 0
fi
exit 0
`,
    );
    chmodSync(compose, 0o755);
    const r = spawnSync(script, ['sample-sink'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        COMPOSE: compose,
        PG_SUPERUSER_SECRET: secret,
        PG_SUPERUSER: 'postgres',
        SLOT_RECOVERY_POLL_INTERVAL: '0',
        SLOT_RECOVERY_POLL_MAX: '3',
      },
    });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /PASS slot recovery sample-sink/);
    const calls = readFileSync(psqlLog, 'utf8').split('\n').filter(Boolean);
    assert.equal(calls.length, 2, calls.join('\n'));
    const prefix = 'pw-from-file|-v ON_ERROR_STOP=1 -h 127.0.0.1 -U postgres -d postgres -At -c ';
    assert.ok(calls[0].startsWith(prefix), calls[0]);
    assert.match(calls[0], /slot_name = 'cdc_sample_sink'/);
    assert.equal(calls[1], `${prefix}select pg_drop_replication_slot('cdc_sample_sink')`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
