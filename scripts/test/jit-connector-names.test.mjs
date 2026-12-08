import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// `yaml` is installed under platform/generate (the workspace package that owns it).
const require = createRequire(new URL('../../platform/generate/package.json', import.meta.url));
// repo-checks runs scripts/test/ without an install, so skip there; the generate workflow installs yaml and runs it.
let parse;
try { ({ parse } = require('yaml')); } catch {}
const skip = parse ? false : 'yaml is not installed (the generate workflow runs this test)';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

// The runbook names the slot and the connector itself (cdc_<db>, cdc-<service>); the generator names them in
// connect/<service>.json and in the <service>-connector container. If the two ever disagree, the runbook stops,
// drops and resets the wrong thing, or nothing at all.
test('slot-recovery names the same slot and connector the generated files create, for every committed connector', { skip }, () => {
  const compose = parse(readFileSync(join(root, 'compose.services.yaml'), 'utf8'));
  const files = readdirSync(join(root, 'connect')).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 2, `expected connect/sample.json and connect/sample-sink.json, got ${files}`);
  for (const f of files) {
    const svc = f.replace(/\.json$/, '');
    const connector = JSON.parse(readFileSync(join(root, 'connect', f), 'utf8'));
    const entry = compose.services[`${svc}-connector`];
    assert.ok(entry, `compose.services.yaml has no ${svc}-connector`);
    const [name, config] = entry.command;
    assert.equal(entry.command.length, 2, `${svc}-connector command ${JSON.stringify(entry.command)}`);
    assert.equal(config, `/connect/${f}`);
    assert.ok(entry.volumes.some((v) => v.target === config && v.source === `./connect/${f}`), `${svc}-connector does not mount ${config}`);

    const r = spawnSync(join(root, 'scripts', 'slot-recovery'), [svc, '--dry-run'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(r.stdout.includes(`/connectors/${name}/stop`), `${svc}: runbook does not stop ${name}:\n${r.stdout}`);
    assert.ok(r.stdout.includes(`/connectors/${name}/offsets`), `${svc}: runbook does not reset ${name}'s offsets`);
    assert.ok(
      r.stdout.includes(`pg_drop_replication_slot('${connector['slot.name']}')`),
      `${svc}: runbook drops a slot other than ${connector['slot.name']}:\n${r.stdout}`,
    );
  }
});
