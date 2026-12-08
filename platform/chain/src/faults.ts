import { compose } from './target.ts';

// Control of sample's test-only fault switches (CONTEXT D-29). `testing.faults` itself is switched on by
// overrides/faults.yaml, which scripts/chain-check applies and removes. These two only move the run-time flag file
// the switch reads, so a poisoned record can finish without a restart.
const FLAG = '/tmp/faults-off';
const NODE = '/nodejs/bin/node';

function inSample(script: string): void {
  const r = compose(['exec', '-T', 'sample', NODE, '-e', script]);
  if (r.status !== 0) throw new Error(`could not change ${FLAG} in the sample container (${r.status}): ${r.stderr}`);
}

/** Writes `/tmp/faults-off`: the fault paths stop applying at once. The container's /tmp is a tmpfs, so this works under read_only. */
export function faultsOff(): void {
  inSample(`require('node:fs').writeFileSync('${FLAG}', '')`);
}

/** Removes the flag file, so the faults the override switched on apply again. */
export function faultsOn(): void {
  inSample(`require('node:fs').rmSync('${FLAG}', { force: true })`);
}

/** True when the running sample container was started with TESTING__FAULTS=true (the override is applied). */
export function faultsConfigured(): boolean {
  const r = compose(['exec', '-T', 'sample', NODE, '-e', 'process.stdout.write(process.env.TESTING__FAULTS ?? "")']);
  return r.status === 0 && r.stdout.trim() === 'true';
}

/** Every host test file starts here: the override must be applied and the flag file absent, or the test would pass vacuously. */
export function requireFaults(): void {
  if (!faultsConfigured()) throw new Error('sample is not running with TESTING__FAULTS=true: run these tests through scripts/chain-check');
  faultsOn();
}
