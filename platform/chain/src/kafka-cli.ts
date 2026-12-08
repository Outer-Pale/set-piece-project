import { randomUUID } from 'node:crypto';
import { composeStream, sleep, KAFKA_TOOLS } from './target.ts';

// Reads Kafka with the console consumer inside the kafka container, so no Kafka client is imported here
// (E7-C-12). Each call signs in as the named principal with the password mounted in that container.
export type Principal = 'admin' | 'svc-sample';
const SECRET: Record<Principal, string> = { admin: 'kafka_admin', 'svc-sample': 'svc-sample' };

export interface Rec {
  headers: Record<string, string>;
  key: string;
  value: string;
}

const H = '~H~';
const F = '~F~';

const SCRIPT = `set -eu
f=$(mktemp)
printf 'security.protocol=SASL_PLAINTEXT\\nsasl.mechanism=SCRAM-SHA-512\\nsasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="%s" password="%s";\\n' "$1" "$(cat "/run/secrets/$2")" > "$f"
exec timeout "$3" /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:9092 --consumer.config "$f" \\
  --topic "$4" --group "$5" --from-beginning \\
  --property print.headers=true --property print.key=true --property print.value=true \\
  --property headers.separator='${H}' --property key.separator='${F}'`;

export function parseLine(line: string): Rec | undefined {
  const parts = line.split(F);
  if (parts.length < 3) return undefined;
  const headers: Record<string, string> = {};
  if (parts[0] !== 'NO_HEADERS') {
    for (const h of parts[0]!.split(H)) {
      const i = h.indexOf(':');
      if (i > 0) headers[h.slice(0, i)] = h.slice(i + 1);
    }
  }
  return { headers, key: parts[1]!, value: parts.slice(2).join(F) };
}

export interface ConsumeOptions {
  topic: string;
  principal: Principal;
  /** Stop after this long, whatever has arrived. */
  windowMs: number;
  /** Stop early when this is true of the records read so far. */
  until?: (records: Rec[]) => boolean;
}

/** Reads `topic` from the beginning with a fresh group and returns what arrived. */
export async function consume(opts: ConsumeOptions): Promise<Rec[]> {
  const group = `sample.chain-${randomUUID()}`;
  const secs = Math.ceil(opts.windowMs / 1000) + 10;
  const child = composeStream([
    'exec', '-T', KAFKA_TOOLS, 'bash', '-c', SCRIPT, '_', opts.principal, SECRET[opts.principal], String(secs), opts.topic, group,
  ]);
  const records: Rec[] = [];
  let buffer = '';
  let stderr = '';
  child.stdout.on('data', (d: Buffer) => {
    buffer += d.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const l of lines) {
      const r = parseLine(l);
      if (r) records.push(r);
    }
  });
  child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
  const deadline = Date.now() + opts.windowMs;
  while (Date.now() < deadline && !opts.until?.(records)) {
    if (child.exitCode !== null) break;
    await sleep(250);
  }
  child.kill('SIGKILL');
  if (records.length === 0 && stderr.includes('Authentication failed')) throw new Error(`consume ${opts.topic} as ${opts.principal}: ${stderr.slice(-500)}`);
  return records;
}

/** Waits until a record with this ce_id is on the topic, or throws with what the consumer said. */
export async function waitForId(topic: string, principal: Principal, id: string, windowMs: number): Promise<Rec[]> {
  const records = await consume({ topic, principal, windowMs, until: (rs) => rs.some((r) => r.headers.ce_id === id) });
  if (!records.some((r) => r.headers.ce_id === id)) {
    throw new Error(`no record with ce_id ${id} on ${topic} within ${windowMs} ms (read ${records.length} records)`);
  }
  return records;
}
