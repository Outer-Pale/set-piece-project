// JiT (OUT-198, plan 05-30, D-12): on harry-msi-server, scripts/authz-check runs the CI authz tests through Kong but must
// not run the ones that stop OpenFGA (the Phase 6 drill) or the cross-tenant one. Those are skipped by name: target.ts
// HOST_SKIPS becomes vitest's testNamePattern (HOST_SKIP_PATTERN, matched against "<describe> <it>"), and
// `scripts/authz-check --list` reads the same lines. A skip name that no longer matches its test, or a pattern that also
// drops a look-alike name (breaker-opens-and-reports-once vs permissions-breaker-opens-and-reports-once), would stop
// OpenFGA on the host or silently skip a required clause.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const authzDir = join(root, 'platform', 'e2e', 'authz');

/** Every it() in the authz test files: its id (before the colon), its full name, and whether its file stops OpenFGA. */
function authzTests() {
  const out = [];
  for (const f of readdirSync(authzDir).filter((x) => x.endsWith('.test.ts')).sort()) {
    const text = readFileSync(join(authzDir, f), 'utf8');
    const describes = [...text.matchAll(/describe\(\s*"([^"]+)"/g)].map((m) => m[1]);
    assert.equal(describes.length, 1, `${f}: expected one describe block`);
    const stopsOpenfga = /\[\s*"stop"\s*,\s*"openfga"\s*\]/.test(text);
    for (const m of text.matchAll(/\bit\(\s*"(([a-z0-9-]+):[^"]*)"/g)) {
      out.push({ file: f, id: m[2], full: `${describes[0]} ${m[1]}`, stopsOpenfga });
    }
  }
  return out;
}

test('authz-host-skips: the host pattern drops exactly HOST_SKIPS, covers every OpenFGA stop, and --list agrees', async () => {
  const prev = process.env.AUTHZ_TARGET;
  delete process.env.AUTHZ_TARGET;
  const { HOST_SKIPS, HOST_SKIP_PATTERN } = await import(pathToFileURL(join(authzDir, 'target.ts')).href);
  if (prev !== undefined) process.env.AUTHZ_TARGET = prev;

  const tests = authzTests();
  const ids = tests.map((t) => t.id);
  assert.ok(ids.includes('permissions-breaker-opens-and-reports-once') && ids.includes('creator-owns'), ids.join(', '));
  assert.equal(new Set(ids).size, ids.length, `duplicate test ids: ${ids.join(', ')}`);

  const skipped = Object.keys(HOST_SKIPS);
  for (const s of skipped) assert.ok(ids.includes(s), `HOST_SKIPS names "${s}", which is no authz test`);

  for (const t of tests) {
    const runsOnHost = HOST_SKIP_PATTERN.test(t.full);
    assert.equal(runsOnHost, !skipped.includes(t.id), `"${t.full}" ${runsOnHost ? 'runs' : 'is skipped'} on the host`);
    if (t.stopsOpenfga) assert.equal(runsOnHost, false, `${t.file} stops OpenFGA but "${t.id}" runs on the host`);
  }
  assert.ok(!skipped.includes('cross-tenant-denied') || tests.some((t) => t.id === 'cross-tenant-denied'));

  // scripts/authz-check --list needs no stack and marks the same tests as skipped on the host.
  const r = spawnSync('bash', [join(root, 'scripts', 'authz-check'), '--list'], { cwd: root, encoding: 'utf8', env: { ...process.env, COMPOSE: '/nonexistent' } });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  for (const t of tests) {
    const line = lines.find((l) => l === t.id || l.startsWith(`${t.id} (`));
    assert.ok(line, `--list does not name ${t.id}:\n${r.stdout}`);
    assert.equal(line.includes('(skipped on the host:'), skipped.includes(t.id), `--list: ${line}`);
  }
  assert.ok(lines.includes('fga-init-second-run'), r.stdout);
});
