import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { generate, readInputs } from '../main.ts';

// The generated kafka/init.sh is only string-checked elsewhere. Here it runs under bash against fake Kafka tools that
// record their argv, the way kafka/init.base.sh calls it (ADMIN_CONFIG and KAFKA_BIN set, BOOTSTRAP defaulted).
// The secrets directory is the one thing rewritten, so the script can read its svc-* passwords outside a container.
const repoRoot = join(import.meta.dirname, '../../..');
const script = generate(readInputs(repoRoot)).get('kafka/init.sh');
const dir = mkdtempSync(join(tmpdir(), 'jit-kafka-init-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const FAKE = `#!/usr/bin/env bash
{ printf '%s' "$(basename "$0")"; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\n'; } >>"$FAKE_LOG"
`;

function runInit(): { status: number | null; stderr: string; calls: string[][]; passwords: Record<string, string> } {
  const bin = join(dir, 'bin');
  const secrets = join(dir, 'secrets');
  mkdirSync(bin, { recursive: true });
  mkdirSync(secrets, { recursive: true });
  for (const t of ['kafka-topics.sh', 'kafka-configs.sh', 'kafka-acls.sh']) {
    writeFileSync(join(bin, t), FAKE);
    chmodSync(join(bin, t), 0o755);
  }
  const passwords: Record<string, string> = {};
  for (const m of script!.matchAll(/\/run\/secrets\/(svc-[a-z0-9-]+)/g)) {
    passwords[m[1]!] = `pw${Object.keys(passwords).length}Abc123`;
    writeFileSync(join(secrets, m[1]!), passwords[m[1]!]!);
  }
  const path = join(dir, 'init.sh');
  writeFileSync(path, script!.replaceAll('/run/secrets/', `${secrets}/`));
  const log = join(dir, 'log');
  writeFileSync(log, '');
  const r = spawnSync('bash', [path], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ADMIN_CONFIG: '/tmp/admin.properties', KAFKA_BIN: bin, FAKE_LOG: log },
  });
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t'));
  return { status: r.status, stderr: r.stderr, calls, passwords };
}

describe('jit: the committed kafka/init.sh runs under bash and calls the Kafka tools as intended', () => {
  it('is generated for the committed contracts', () => {
    expect(script).toBeDefined();
  });

  const { status, stderr, calls, passwords } = script ? runInit() : { status: -1, stderr: 'no script', calls: [], passwords: {} };
  const argAfter = (c: string[], flag: string) => c[c.indexOf(flag) + 1];

  it('exits 0 and every call uses kafka:9092 and the admin config it was given', () => {
    expect(status, stderr).toBe(0);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(argAfter(c, '--bootstrap-server'), c.join(' ')).toBe('kafka:9092');
      expect(argAfter(c, '--command-config'), c.join(' ')).toBe('/tmp/admin.properties');
    }
  });

  it('each created topic gets its config re-applied as one --add-config argument', () => {
    const creates = calls.filter((c) => c[0] === 'kafka-topics.sh');
    expect(creates.length).toBeGreaterThan(0);
    for (const c of creates) {
      expect(c).toContain('--create');
      expect(c).toContain('--if-not-exists');
      expect(argAfter(c, '--replication-factor')).toBe('1');
      const topic = argAfter(c, '--topic')!;
      const alter = calls.find((x) => x[0] === 'kafka-configs.sh' && x.includes('topics') && argAfter(x, '--entity-name') === topic);
      expect(alter, `config for ${topic}`).toBeDefined();
      expect(argAfter(alter!, '--add-config')).toMatch(/^retention\.ms=-?\d+(,retention\.bytes=-?\d+)?$/);
    }
    const ev = creates.filter((c) => argAfter(c, '--topic')!.startsWith('ev.'));
    for (const c of ev) expect(argAfter(c, '--partitions')).toBe('3');
  });

  it('each service user gets the password from its own secret file, and no service principal is granted a write', () => {
    const users = calls.filter((c) => c[0] === 'kafka-configs.sh' && c.includes('users'));
    expect(users.length).toBe(Object.keys(passwords).length);
    for (const c of users) {
      const user = argAfter(c, '--entity-name')!;
      expect(argAfter(c, '--add-config')).toBe(`SCRAM-SHA-512=[password=${passwords[user]}]`);
    }
    for (const c of calls.filter((x) => x[0] === 'kafka-acls.sh')) {
      expect(c[c.indexOf('--command-config') + 2]).toBe('--add');
      const principal = argAfter(c, '--allow-principal')!;
      if (principal.startsWith('User:svc-')) {
        const ops = c.flatMap((a, i) => (a === '--operation' ? [c[i + 1]] : []));
        expect(ops.every((o) => o === 'Read' || o === 'Describe'), c.join(' ')).toBe(true);
      }
    }
  });
});
