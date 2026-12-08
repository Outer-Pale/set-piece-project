// scripts/failure-drill (plan 06-10): --list, --dry-run, and the restore after a failing check, with a fake Compose
// (as the slot recovery tests) and a stand-in check on DRILL_CHECK.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', 'failure-drill');
const fake = join(here, 'fixtures', 'fake-compose');
const STEPS = ['kafka', 'connect', 'postgres', 'openfga', 'edge-auth', 'keycloak'];

// run(args, failOn): the stand-in check fails for "<step> <phase>" when it equals failOn, and logs every call.
function run(args, failOn = '') {
  const dir = mkdtempSync(join(tmpdir(), 'drill-'));
  const log = join(dir, 'log');
  const checks = join(dir, 'checks');
  const check = join(dir, 'check');
  writeFileSync(log, '');
  writeFileSync(checks, '');
  writeFileSync(join(dir, 'table'), '');
  writeFileSync(check, `#!/usr/bin/env bash\necho "$1 $2" >>"${checks}"\n[ "$1 $2" != "${failOn}" ]\n`);
  chmodSync(check, 0o755);
  const r = spawnSync(script, args, {
    encoding: 'utf8',
    env: { ...process.env, COMPOSE: fake, FAKE_COMPOSE_LOG: log, FAKE_COMPOSE_SCRIPT: join(dir, 'table'), DRILL_CHECK: check },
  });
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  const checked = readFileSync(checks, 'utf8').split('\n').filter(Boolean);
  rmSync(dir, { recursive: true, force: true });
  return { ...r, calls, checked };
}

test('failure-drill --list: every S5 step in order, each with what it expects', () => {
  const r = run(['--list']);
  assert.equal(r.status, 0, r.stderr);
  const names = r.stdout.split('\n').filter(Boolean).map((l) => l.split(':')[0]);
  assert.deepEqual(names, STEPS);
  assert.deepEqual(r.calls, []);
});

test('failure-drill --dry-run: prints the Compose commands and runs nothing', () => {
  const r = run(['--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  for (const s of STEPS) {
    assert.match(r.stdout, new RegExp(`would run: .* stop ${s}\\b`));
    assert.match(r.stdout, new RegExp(`would run: .* up -d --no-deps --no-recreate --wait ${s}\\b`));
  }
  assert.deepEqual(r.calls, []);
  assert.deepEqual(r.checked, []);
});

test('failure-drill <step>: before, stop, down check, restore, up check, PASS', () => {
  const r = run(['postgres']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.calls, ['stop postgres', 'up -d --no-deps --no-recreate --wait postgres']);
  assert.deepEqual(r.checked, ['postgres before', 'postgres down', 'postgres up']);
  assert.match(r.stdout, /^PASS postgres$/m);
});

test('failure-drill: a failing down check still restores the dependency, says FAIL and exits 1', () => {
  const r = run(['kafka'], 'kafka down');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^FAIL kafka \(down\)$/m);
  assert.deepEqual(r.calls, ['stop kafka', 'up -d --no-deps --no-recreate --wait kafka']);
});

test('failure-drill: with no step it runs every step, and one failure does not stop the rest', () => {
  const r = run([], 'openfga up');
  assert.equal(r.status, 1);
  for (const s of STEPS.filter((s) => s !== 'openfga')) assert.match(r.stdout, new RegExp(`^PASS ${s}$`, 'm'));
  assert.match(r.stdout, /^FAIL openfga \(up\)$/m);
  assert.equal(r.calls.filter((c) => c.startsWith('stop ')).length, STEPS.length);
  assert.equal(r.calls.filter((c) => c.startsWith('up ')).length, STEPS.length);
});

test('failure-drill: an unknown step is refused before anything runs', () => {
  const r = run(['redis']);
  assert.equal(r.status, 2);
  assert.deepEqual(r.calls, []);
});
