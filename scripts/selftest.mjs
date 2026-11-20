// Tests the checks themselves: each must pass on the real files and fail on its broken fixture,
// naming every kind of fault the fixture holds. A check that cannot fail proves nothing.
// Run from the repo root: node scripts/selftest.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const EVIDENCE = 'docs/adr/evidence';
const MODELS = `${EVIDENCE}/models`;
const CASES = [
  { name: 'master format check passes on docs/adr', command: ['node', 'scripts/master-adr-check.mjs'], expect: 0 },
  {
    name: 'master format check fails on the broken record',
    command: ['node', 'scripts/master-adr-check.mjs', 'scripts/fixtures/broken-adr'],
    expect: 1,
    mustMention: [
      'missing the "Chassis records affected" field', 'Level must be', 'reads as a conversation',
      '"R-01.3a" is not a plain rule or fitness function id', '"**FF-01.2**" is not a plain rule or fitness function id',
      'does not belong to ADR', 'out of sequence', 'names no rule and no scenario', 'must have 4 filled cells',
      '"On failure" must be', 'needs a "### Revisit when"', 'S-99, which is not on scenarios.md',
      'ADR 0042, which does not exist', 'evidence/missing.md, which does not exist', 'R-03.99, which is not a rule',
      'FF-99.1, which is not a fitness function', 'is not listed under "Rules with no check"',
      '"Checks" must be', 'without a reason',
      'holds a placeholder', 'names record 0077, which does not exist',
      'a rule needs an id and a row', 'state must be Closed, Closed if ruled, Accepted, Accepted if ruled or Open',
      'R-02.3, which is not a rule of ADR 0001', 'T-99, which is not a tension', 'names no tool or method that could fail',
      '"Every service MUST pin its lockfile',
      'R-03.4, which is not a rule of ADR 0001', 'ADR 0043, which does not exist',
      'T-3 is Closed, but R-01.1 that it rests on is still proposed',
      'T-4 is Closed, but R-01.1 that it rests on is still proposed',
      'T-5 is Closed, but R-01.2 that it rests on is still proposed',
      'T-6 is Closed, but R-01.2 that it rests on is still proposed', 'FF-01.8 names no tool or method that could fail',
      'T-7 is Closed, but R-01.2 that it rests on is still proposed', 'T-8 is Closed, but R-01.2', 'T-9 is Closed, but R-01.1, R-01.2, R-01.3', 'FF-01.10 names no tool or method that could fail', 'FF-01.9 names no tool or method that could fail',
      'FF-01.7 names no tool or method that could fail',
    ],
  },
  { name: 'fitness register and dependency table are up to date', command: ['node', 'scripts/adr-fitness.mjs', '--check'], expect: 0 },
  { name: 'Compose policy passes on the capacity spike', command: ['node', 'scripts/compose-policy.mjs', `${EVIDENCE}/capacity-spike/compose.yaml`], expect: 0 },
  { name: 'Compose policy passes on the recovery spike', command: ['node', 'scripts/compose-policy.mjs', `${EVIDENCE}/recovery-spike/compose.yaml`], expect: 0 },
  {
    name: 'Compose policy fails on the broken project',
    command: ['node', 'scripts/compose-policy.mjs', 'scripts/fixtures/broken-compose/compose.yaml'],
    expect: 1,
    mustMention: [
      'no-limit: [R-03.2]', 'big-one-shot: [R-03.2]', 'quietly-large: [R-03.2]', 'thirty-copies: [R-03.2]',
      'project: [R-03.2] memory limits', 'no-healthcheck: [R-03.3]', 'check-that-cannot-fail: [R-03.3]',
      'keeps-capabilities: [R-03.5]', 'adds-capability: [R-03.5]', 'docker-socket: [R-03.5]', 'host-path: [R-03.5]',
      'host-network: [R-03.5]', 'borrowed-network: [R-03.5]', 'borrowed-volumes: [R-03.5]', 'hidden-in-a-profile: [R-03.5]',
      'pretend-one-shot: [R-03.7]', 'unpinned: [R-03.8]', 'floating-tag: [R-03.8]', 'open-port: [R-03.8]',
      'loopback-port: [R-03.8]', 'stateless-database: [R-03.9]', 'anonymous-volume: [R-03.9]', 'no-rotation: [R-03.10]',
      'kong: [R-06.2] the gateway publishes', "kong: [R-06.2] the gateway's admin interface", 'secret-in-env: [R-13.3]',
      'address-with-password: [R-13.3]', 'password-in-a-query: [R-13.3]', 'jaas-config: [R-13.3]', 'self-exempt: [R-13.3]',
      'binds-a-secret: [R-13.3]', 'secrets-folder: [R-13.3]', 'secret-on-command-line: [R-13.3]',
      'connector.bad.json: [R-13.8]', 'project: [R-26.2]', 'on-admin: [R-29.1] is on the admin network',
      'on-admin-with-policy: [R-29.1]', 'same-secret-other-name',
      'true-by-path: [R-03.3]', 'check-that-shrugs: [R-03.3]', 'short-secret-name: [R-13.3]',
      'volume-that-is-a-folder: [R-03.5]', 'listed-but-writable: [R-03.5] mounts the listed host path',
      'waits-without-health: [R-03.3]', 'kong: [R-03.3] the gateway waits', 'big-one-shot: [R-03.10]',
      'bridges-networks: [R-29.1] is on both',
      'lookalike-on-admin: [R-29.1] is on the admin network', 'tool-on-both-networks: [R-29.1] is on both',
      'host-device: [R-03.5]', 'shares-ipc: [R-03.5]', 'host-users: [R-03.5]', 'unconfined: [R-03.5]',
      'sleepy-check: [R-03.3]', 'data-elsewhere: [R-03.9] has a named volume, but not at its data folder',
      'secret-as-config: [R-13.3]', 'kong: [R-03.3] the gateway does not wait for edge-auth',
      'connector.twice.json: [R-13.8]',
      'socket-as-secret: [R-03.5]', 'on-renamed-admin: [R-29.1] is on the admin network', 'tool-on-admin: [R-29.1] is on the admin network',
      'shell-check: [R-03.3]', 'kafka-data-astray: [R-03.9]', 'project: [R-26.2] folder shared', 'pem-in-env: [R-13.3]',
      'connector.jaas.json: [R-13.8]',
      'pg-data-astray: [R-03.9]', 'volume one-set-of-files is mounted by more than one service', 'label-off: [R-03.5]',
      'true-or-false: [R-03.3]', 'edge: [R-06.2]', 'holds-an-owner-password: [R-29.4]', 'outbox-svc_1.json: [R-13.8]',
      'numbered-secret: [R-13.3]', 'secret-in-a-flag: [R-13.3]', 'secret-in-the-check: [R-13.3] a secret in the health check',
      'networks left and right are one network',
      'can-swap: [R-03.2] memswap_limit', 'other-name: [R-03.5] takes other names', 'named-container: [R-03.5] takes the container name',
      'with-a-gpu: [R-03.5]', 'jvm-that-lingers: [R-03.7]', 'folder bound is mounted for writing by more than one service',
      'row-job-with-owner: [R-29.4]',
      'loose-tag: [R-03.8]', 'jvm-told-to-linger: [R-03.7]', 'config db-address holds a secret in its content',
      'pg-elsewhere: [R-03.9] has a named volume, but not at its data folder /data/pg', 'folder inner is mounted for writing by more than one service',
      'engine-pipe: [R-03.5] has a mount of type npipe',
      'beside-keycloak: [R-14.4]', 'metrics-with-no-volume: [R-03.9]',
      'hook-with-everything: [R-03.5] has a lifecycle hook', 'volume borrowed is external',
      'data-in-memory: [R-03.9] has a tmpfs', 'config-from-the-host: [R-03.5] config host-file comes from',
      'tools-beside-keycloak: [R-14.4]', 'password-in-a-file-name: [R-13.3]',
      'host-names: [R-03.5] shares a namespace', 'never-killed: [R-03.2] oom_kill_disable', 'job-beside-keycloak: [R-14.4]',
      'full-name-mongo: [R-03.9]', 'bearer-in-env: [R-13.3]', 'passphrase-in-env: [R-13.3]', 'network hostlike is Docker\'s own network "host"',
    ],
  },
  {
    name: 'Compose policy for a release refuses an image with no digest',
    command: ['node', 'scripts/compose-policy.mjs', `${EVIDENCE}/capacity-spike/compose.yaml`, '--digests'],
    expect: 1,
    mustMention: ['[R-28.17]'],
  },
  { name: 'outbox model: design holds, weakened variants fail', command: ['python', 'outbox_model.py'], cwd: MODELS, expect: 0 },
  { name: 'grants model: design holds, weakened variants fail', command: ['python', 'grants_model.py'], cwd: MODELS, expect: 0 },
  { name: 'discard model: design holds, the literal reading fails', command: ['python', 'discard_model.py'], cwd: MODELS, expect: 0 },
  { name: 'saga model: design holds, weakened variants fail', command: ['python', 'saga_model.py'], cwd: MODELS, expect: 0 },
  { name: 'saga on a shared topic: design holds, the old wording fails', command: ['python', 'saga_shared_topic.py'], cwd: MODELS, expect: 0 },
  { name: 'compensation sent again: design holds, the old wording fails', command: ['python', 'saga_refused_undo.py'], cwd: MODELS, expect: 0 },
  { name: 'snapshot rebuild: stated order holds, the reverse fails', command: ['python', 'snapshot_rebuild.py'], cwd: MODELS, expect: 0 },
  { name: 'users service crash with a write in flight: waiting holds, serving at once fails', command: ['python', 'perm_crash_inflight.py'], cwd: MODELS, expect: 0 },
  { name: 'late OpenFGA write: lock kept holds, lock released fails', command: ['python', 'late_fga_write.py'], cwd: MODELS, expect: 0 },
  { name: 'undo against a topic kept for good: rows never pruned holds, pruning fails', command: ['python', 'restore_kept_topic.py'], cwd: MODELS, expect: 0 },
];
// The spikes need Docker and several minutes, so they are not rerun here. Their recorded output must be clean.
const RECORDED = [`${EVIDENCE}/capacity-spike/test-output.txt`, `${EVIDENCE}/recovery-spike/test-output.txt`];

let failed = 0;
for (const test of CASES) {
  const [program, ...args] = test.command;
  const result = spawnSync(program, args, { cwd: test.cwd, encoding: 'utf8' });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const missing = (test.mustMention ?? []).filter((text) => !output.includes(text));
  const ok = result.status === test.expect && missing.length === 0;
  if (!ok) failed += 1;
  const detail = test.mustMention ? `, ${test.mustMention.length - missing.length} of ${test.mustMention.length} expected faults named` : '';
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${test.name} (exit ${result.status}${detail})`);
  for (const text of missing) console.log(`       not reported: ${text}`);
}
for (const file of RECORDED) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const passes = lines.filter((line) => line.startsWith('ok ')).length;
  const fails = lines.filter((line) => line.startsWith('FAIL')).length;
  const ok = fails === 0 && passes > 0 && lines.includes('exit=0');
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} recorded spike output is clean: ${file} (${passes} passed, ${fails} failed)`);
}
const total = CASES.length + RECORDED.length;
if (failed > 0) {
  console.error(`\n${failed} of ${total} self-tests failed.`);
  process.exit(1);
}
console.log(`\n${total} self-tests pass.`);
