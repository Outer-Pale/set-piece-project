import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { count, q, SAMPLE_DB, SINK_DB, sql } from './hostdb.ts';
import { consume, type Principal, type Rec } from './kafka-cli.ts';
import { compose, sleep, KAFKA_TOOLS } from './target.ts';

/**
 * Tags every row a host test creates: example names carry it, hand-made records use it in their key, and scripts/chain-check
 * deletes by it in its EXIT trap. chain-check exports CHAIN_RUN_ID so the tests and the trap agree.
 */
export const RUN = process.env.CHAIN_RUN_ID ?? randomUUID().slice(0, 8);

/** The inbox subscribers (04-24, 04-25). */
export const SAMPLE_SUB = 'sample.example';
export const SINK_SUB = 'sample-sink.commands';

export async function waitFor(what: string, check: () => boolean | Promise<boolean>, timeoutMs = 90_000, everyMs = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(everyMs);
  }
  throw new Error(`timed out after ${timeoutMs} ms waiting for: ${what}`);
}

// State, always read through Postgres as the superuser (CONTEXT D-31).
export const effects = (ceId: string): number => count(SAMPLE_DB, `select count(*) from testing_effects where ce_id = ${q(ceId)}`);
export const inbox = (db: string, subscriber: string, ceId: string): number =>
  count(db, `select count(*) from chassis_inbox where subscriber = ${q(subscriber)} and id = ${q(ceId)}`);
export const parkedByKey = (db: string, subscriber: string, key: string): number =>
  count(db, `select count(*) from chassis_parked where subscriber = ${q(subscriber)} and partition_key = ${q(key)}`);
export const parkedByCeId = (db: string, subscriber: string, ceId: string): number =>
  count(db, `select count(*) from chassis_parked where subscriber = ${q(subscriber)} and headers->>'ce_id' = ${q(ceId)}`);
export const deliveries = (db: string, subscriber: string): number =>
  count(db, `select count(*) from chassis_delivery where subscriber = ${q(subscriber)}`);
export const outboxRows = (): number => count(SAMPLE_DB, 'select count(*) from chassis_outbox');

/** Reads `topic` as `admin` until a record satisfies `want`, and returns every record read. Throws when none arrives in time. */
export async function find(topic: string, want: (r: Rec) => boolean, windowMs = 90_000, principal: Principal = 'admin'): Promise<Rec> {
  const records = await consume({ topic, principal, windowMs, until: (rs) => rs.some(want) });
  const hit = records.find(want);
  if (!hit) throw new Error(`no matching record on ${topic} within ${windowMs} ms (read ${records.length} records)`);
  return hit;
}

export interface Produce {
  topic: string;
  key: string;
  /** The ce_source header. The connector stamps the real sender; a test sets it to forge one. */
  source: string;
  type: string;
  payload: unknown;
  tenant: string;
  ceId?: string;
  /** Overrides for single headers; `undefined` leaves the header out. */
  headers?: Record<string, string | undefined>;
}

/**
 * Produces one record as the operator's `admin` principal through the console producer in the kafka container (no Kafka
 * client is imported here, E7-C-12). Headers are built by hand: platform/chain imports no chassis package (plan 04-26).
 * Returns the ce_id.
 */
export function produce(p: Produce): string {
  const ceId = p.ceId ?? randomUUID();
  const headers: Record<string, string | undefined> = {
    'content-type': 'application/json',
    ce_specversion: '1.0',
    ce_id: ceId,
    ce_source: p.source,
    ce_type: p.type,
    ce_subject: `chain/${p.key}`,
    ce_time: new Date().toISOString(),
    ce_dataschema: `https://outer-pale.github.io/set-piece-project/${p.source}/${p.type}/1.json`,
    ce_tenantid: p.tenant,
    ce_aggregateversion: '1',
    ce_correlationid: randomUUID(),
    ce_authtype: 'service',
    ce_authid: 'chain-check',
    ce_authclaims: '{}',
    ...p.headers,
  };
  const head = Object.entries(headers)
    .filter((e): e is [string, string] => e[1] !== undefined)
    .map(([k, v]) => `${k}~K~${v}`)
    .join('~H~');
  const line = `${head}~D~${p.key}~F~${JSON.stringify(p.payload)}\n`;
  const script = `set -eu
f=$(mktemp)
printf 'security.protocol=SASL_PLAINTEXT\\nsasl.mechanism=SCRAM-SHA-512\\nsasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="admin" password="%s";\\n' "$(cat /run/secrets/kafka_admin)" > "$f"
exec /opt/kafka/bin/kafka-console-producer.sh --bootstrap-server kafka:9092 --producer.config "$f" --topic "$1" \\
  --property parse.headers=true --property parse.key=true \\
  --property headers.delimiter='~D~' --property headers.separator='~H~' --property headers.key.separator='~K~' --property key.separator='~F~'`;
  const r = compose(['exec', '-T', KAFKA_TOOLS, 'bash', '-c', script, '_', p.topic], line);
  if (r.status !== 0) throw new Error(`produce to ${p.topic} failed (${r.status}): ${r.stderr.trim().slice(-400)}`);
  return ceId;
}

/** A payload sample's handler accepts (`sample.example.created.v1`, schema rev 1). The name carries the run id. */
export const examplePayload = (suffix: string, id: string = randomUUID()) => ({ id, name: `chain-${RUN}-${suffix}`, version: 1 });

/** True once the sample container reports healthy again (after a kill or a crash on purpose). */
export function sampleHealthy(): boolean {
  const r = compose(['ps', '--format', '{{.Health}}', 'sample']);
  return r.status === 0 && r.stdout.trim() === 'healthy';
}

export { SAMPLE_DB, SINK_DB, sql };

/** A valid event record for sample's own subscription. Once handled it has one inbox row (and one testing_effects row when faults are on). */
export async function sentinelEvent(tenant: string, suffix: string): Promise<string> {
  const id = randomUUID();
  const ceId = produce({ topic: 'ev.sample.example', key: id, source: 'sample', type: 'sample.example.created.v1', payload: examplePayload(suffix, id), tenant });
  await waitFor(`sentinel event ${suffix} handled`, () => inbox(SAMPLE_DB, SAMPLE_SUB, ceId) === 1);
  return ceId;
}

/** A valid `sample-sink.record.v1` command from sample. Once committed it has one inbox row in sample-sink's database. */
export async function sentinelCommand(tenant: string, suffix: string): Promise<string> {
  const exampleId = randomUUID();
  const ceId = produce({ topic: 'cmd.sample-sink', key: exampleId, source: 'sample', type: 'sample-sink.record.v1', payload: { exampleId, note: `chain-${RUN}-${suffix}` }, tenant });
  await waitFor(`sentinel command ${suffix} committed`, () => inbox(SINK_DB, SINK_SUB, ceId) === 1);
  return ceId;
}

/**
 * Ensures sample is running, whatever a test did to it. Starts its existing container, which keeps its configuration (the
 * override). `docker start`, not `compose start`: Compose would also start sample's dependencies again, and since Phase 5
 * those include permissions and its one-shot connector, so a dependency's state could fail the start (exit 255).
 */
export async function ensureSampleUp(timeoutMs = 180_000): Promise<void> {
  const id = compose(['ps', '-aq', 'sample']).stdout.trim();
  if (!id) throw new Error('sample has no container to start');
  const started = spawnSync('docker', ['start', id], { encoding: 'utf8', timeout: 60_000 });
  if (started.status !== 0) throw new Error(`docker start sample failed (${started.status}): ${(started.stderr ?? '').trim().slice(-300)}`);
  try {
    await waitFor('sample healthy', sampleHealthy, timeoutMs, 2000);
  } catch (error) {
    // Say what state sample is in, so a failure shows whether it never started, is still starting or keeps restarting.
    const ps = compose(['ps', '-a', '--format', '{{.State}} {{.Status}}', 'sample']);
    throw new Error(`${(error as Error).message}; sample is: ${ps.stdout.trim() || ps.stderr.trim()}`);
  }
}
