import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { consume } from '../src/kafka-cli.ts';
import { compose, KAFKA_TOOLS } from '../src/target.ts';

// Runs the Kafka console tools inside the kafka container as the named principal, with the password file mounted
// there. Nothing here imports a Kafka client (E7-C-12).
const PRODUCE = `set -u
f=$(mktemp)
printf 'security.protocol=SASL_PLAINTEXT\\nsasl.mechanism=SCRAM-SHA-512\\nsasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="%s" password="%s";\\n' "$1" "$(cat "/run/secrets/$2")" > "$f"
printf '%s:%s\\n' "$4" "$5" | timeout 60 /opt/kafka/bin/kafka-console-producer.sh --bootstrap-server kafka:9092 --producer.config "$f" \\
  --topic "$3" --property parse.key=true --property key.separator=: 2>&1
echo "exit=$?"`;

const CREATE = `set -eu
f=$(mktemp)
printf 'security.protocol=SASL_PLAINTEXT\\nsasl.mechanism=SCRAM-SHA-512\\nsasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="admin" password="%s";\\n' "$(cat /run/secrets/kafka_admin)" > "$f"
for t in "$@"; do /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --command-config "$f" --create --if-not-exists --topic "$t" --partitions 1 --replication-factor 1; done`;

function produce(user: string, secret: string, topic: string, key: string) {
  const r = compose(['exec', '-T', KAFKA_TOOLS, 'bash', '-c', PRODUCE, '_', user, secret, topic, key, 'value']);
  return { out: r.stdout + r.stderr, exit: r.status };
}

const DENIED = /TopicAuthorizationException|Not authorized|AuthorizationException/;

async function arrived(topic: string, key: string): Promise<boolean> {
  const records = await consume({ topic, principal: 'admin', windowMs: 20_000, until: (rs) => rs.some((r) => r.key === key) });
  return records.some((r) => r.key === key);
}

describe('kafka principals (E7-G-4, E7-G-5, clause 11)', () => {
  it('service-principal-cannot-produce', async () => {
    const key = `svc-${randomUUID()}`;
    const r = produce('svc-sample', 'svc-sample', 'ev.sample.example', key);
    expect(r.out).toMatch(DENIED);
    expect(await arrived('ev.sample.example', key)).toBe(false);
  });

  it('connect-producer-only-on-three-prefixes', async () => {
    // The topics exist, so a refusal is the ACL and not a missing topic (auto-creation is off).
    const made = compose(['exec', '-T', KAFKA_TOOLS, 'bash', '-c', CREATE, '_', 'ev.x', 'audit.x', 'cmd.x', 'other.x']);
    expect(made.status, made.stderr).toBe(0);

    for (const topic of ['ev.x', 'audit.x', 'cmd.x']) {
      const key = `ok-${randomUUID()}`;
      const r = produce('connect-producer', 'connect_producer', topic, key);
      expect(r.out, topic).not.toMatch(DENIED);
      expect(await arrived(topic, key), `${topic} received the record`).toBe(true);
    }
    for (const topic of ['other.x', 'connect-configs']) {
      const key = `no-${randomUUID()}`;
      const r = produce('connect-producer', 'connect_producer', topic, key);
      expect(r.out, topic).toMatch(DENIED);
      expect(await arrived(topic, key), `${topic} must not receive the record`).toBe(false);
    }
  });
});
