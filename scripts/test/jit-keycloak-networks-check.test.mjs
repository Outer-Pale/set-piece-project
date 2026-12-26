// The stack workflow's own check of Keycloak's networks (spike/tests/k4.sh, E-2) must accept the networks
// compose.base.yaml gives Keycloak, and still refuse any other. Docker is a stand-in that answers `inspect`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');

/** The exit code of check E-2 when Keycloak's container is on these networks. */
function e2(networks) {
  const bin = mkdtempSync(join(tmpdir(), 'jit-k4-'));
  try {
    // Docker's template walks a map in key order and prints each name with a space after it.
    const line = networks.map((n) => `setpiece_${n} `).sort().join('');
    writeFileSync(join(bin, 'docker'), `#!/bin/sh\ncase "$*" in inspect*setpiece-keycloak-1*) echo '${line}' ;; *) exit 1 ;; esac\n`);
    chmodSync(join(bin, 'docker'), 0o755);
    const r = spawnSync('bash', ['-c', `
      ROOT=$PWD NODE_IMAGE=none
      check() { local id=$1; shift 2; [ "$id" = E-2 ] || return 0; "$@" > /dev/null 2>&1; echo "E-2 rc=$?"; }
      . spike/tests/k4.sh`], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    const m = /^E-2 rc=(\d+)$/m.exec(r.stdout);
    assert.ok(m, `check E-2 did not run: ${r.stdout}${r.stderr}`);
    return Number(m[1]);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

test("jit-k4-networks: the stack check E-2 accepts exactly the networks compose.base.yaml gives Keycloak", () => {
  const block = /^ {2}keycloak:\n((?: {4}.*\n|\s*\n)+)/m.exec(readFileSync(join(ROOT, 'compose.base.yaml'), 'utf8'))[1];
  const networks = /^ {4}networks: \[([^\]]+)\]/m.exec(block)[1].split(',').map((s) => s.trim());
  assert.ok(networks.includes('idp'));
  assert.equal(e2(networks), 0, `E-2 fails with Keycloak on ${networks.join(', ')}, as compose.base.yaml has it`);
  assert.notEqual(e2([...networks, 'services']), 0, 'E-2 must still refuse a network Keycloak should not be on');
});
