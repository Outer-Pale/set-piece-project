import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// scripts/chain-check (04-28; D-29) applies the faults override to sample and must put sample back without it on
// every path. It finds its root from its own location, so a copy runs in a temporary tree with a fake vitest, a fake
// Compose and a fake docker.
const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, '..', 'chain-check');

function tree({ composeFailsOverride = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'jit-chaincheck-'));
  mkdirSync(join(dir, 'scripts'));
  copyFileSync(source, join(dir, 'scripts', 'chain-check'));
  chmodSync(join(dir, 'scripts', 'chain-check'), 0o755);
  mkdirSync(join(dir, 'platform/chain/overrides'), { recursive: true });
  writeFileSync(join(dir, 'platform/chain/overrides/faults.yaml'), 'services: {}\n');
  mkdirSync(join(dir, 'platform/chain/node_modules/.bin'), { recursive: true });
  const vitest = join(dir, 'platform/chain/node_modules/.bin/vitest');
  writeFileSync(
    vitest,
    `#!/usr/bin/env bash
for a in "$@"; do case "$a" in --outputFile=* | --outputFile.json=*) out=\${a#*=} ;; esac; done
cat >"$out" <<'JSON'
{"testResults":[{"assertionResults":[{"status":"passed","title":"commit arrives"},{"status":"failed","title":"poison parks","failureMessages":["boom\\nstack"]}]}]}
JSON
exit 1
`,
  );
  chmodSync(vitest, 0o755);
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'docker'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(bin, 'docker'), 0o755);
  const log = join(dir, 'compose.log');
  writeFileSync(log, '');
  const compose = join(dir, 'compose');
  writeFileSync(
    compose,
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"${log}"
case "$*" in
  "exec -T"*) cat >/dev/null; printf '2026-12-01 00:00:00+00\\n' ;;
  "ps "*) printf 'healthy\\n' ;;
  "-f "*) ${composeFailsOverride ? 'exit 1' : 'exit 0'} ;;
esac
exit 0
`,
  );
  chmodSync(compose, 0o755);
  const run = (args = []) => {
    const r = spawnSync(join(dir, 'scripts', 'chain-check'), args, {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, COMPOSE: compose },
    });
    return { ...r, calls: readFileSync(log, 'utf8').split('\n').filter(Boolean) };
  };
  return { dir, run, override: join(dir, 'platform/chain/overrides/faults.yaml') };
}

const isRestore = (c) => c === 'up -d --no-deps --force-recreate sample';

test('chain-check restores sample without the faults override when a host test fails, and when applying the override fails', () => {
  for (const composeFailsOverride of [false, true]) {
    const t = tree({ composeFailsOverride });
    try {
      const r = t.run();
      assert.notEqual(r.status, 0, `${composeFailsOverride}: ${r.stdout}\n${r.stderr}`);
      const apply = r.calls.findIndex((c) => c === `-f ${t.override} up -d --no-deps --force-recreate sample`);
      assert.ok(apply >= 0, r.calls.join('\n'));
      const restore = r.calls.findIndex(isRestore);
      assert.ok(restore > apply, `no restore after the override was applied:\n${r.calls.join('\n')}`);
      // The last thing done to sample is the restore: nothing re-applies the override after it.
      const lastUp = r.calls.map((c, i) => [c, i]).filter(([c]) => / up .*sample$|^up .*sample$/.test(c)).pop();
      assert.ok(isRestore(lastUp[0]), `last up was: ${lastUp[0]}`);
      if (!composeFailsOverride) {
        assert.match(r.stdout, /^PASS commit arrives$/m);
        assert.match(r.stdout, /^FAIL poison parks$/m);
      }
    } finally {
      rmSync(t.dir, { recursive: true, force: true });
    }
  }
});
