import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// CHAIN_TARGET picks the Compose wrapper: `ci` is the test-only stand-in in platform/chain/ci (Actions),
// `host` is the real stack's scripts/compose (harry-msi-server, plan 04-28).
export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const TARGET: 'ci' | 'host' = process.env.CHAIN_TARGET === 'host' ? 'host' : 'ci';
export const COMPOSE = `${ROOT}${TARGET === 'ci' ? 'platform/chain/ci/compose' : 'scripts/compose'}`;

/**
 * Where the Kafka console tools run. The stand-in's kafka container mounts every password the tests use; Phase 1's does not,
 * so on the host they run in chain-kafka, from the test-only override that scripts/chain-check starts (plan 04-29).
 */
export const KAFKA_TOOLS = TARGET === 'ci' ? 'kafka' : 'chain-kafka';
const PRE = TARGET === 'ci' ? [] : ['-f', `${ROOT}platform/chain/overrides/kafka-tools.yaml`];

/** How long a negative check waits for a record that must not come (clauses 1 and 12). */
export const WINDOW_MS = 30_000;

export interface Result {
  stdout: string;
  stderr: string;
  status: number | null;
}

export function compose(args: string[], input?: string, timeoutMs = 120_000): Result {
  const r = spawnSync(COMPOSE, [...PRE, ...args], { input, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', status: r.status };
}

export function composeStream(args: string[]) {
  return spawn(COMPOSE, [...PRE, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
