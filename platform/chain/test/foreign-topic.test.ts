import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { consume, waitForId } from '../src/kafka-cli.ts';
import { exampleRow, insertSql } from '../src/outbox-row.ts';
import { psql } from '../src/psql.ts';
import { compose, WINDOW_MS, KAFKA_TOOLS } from '../src/target.ts';

describe('connector: an outbox row cannot reach a foreign or internal topic', () => {
  it('foreign-topic-row-dropped-by-filter', async () => {
    // A topic that exists, so a leaked record would be visible instead of failing for want of a topic.
    const made = compose([
      'exec', '-T', KAFKA_TOOLS, 'bash', '-c',
      'f=$(mktemp); printf "security.protocol=SASL_PLAINTEXT\\nsasl.mechanism=SCRAM-SHA-512\\nsasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username=\\"admin\\" password=\\"%s\\";\\n" "$(cat /run/secrets/kafka_admin)" > $f; ' +
        '/opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --command-config $f --create --if-not-exists --topic ev.other.thing --partitions 1 --replication-factor 1',
    ]);
    expect(made.status, made.stderr).toBe(0);

    const foreign = exampleRow({ topic: 'ev.other.thing', aggregateid: `foreign-${randomUUID()}`, type: 'other.thing.created.v1' });
    const internal = exampleRow({ topic: 'connect-configs', aggregateid: `internal-${randomUUID()}`, type: 'other.thing.created.v1' });
    const valid = exampleRow();
    psql('sample_owner', 'sample', `${insertSql(foreign)};\n${insertSql(internal)};\n${insertSql(valid)};\n`);

    // The valid row comes after both in commit order, so once it has arrived the connector has passed them.
    await waitForId('ev.sample.example', 'svc-sample', valid.id, 90_000);

    for (const [topic, row] of [['ev.other.thing', foreign], ['connect-configs', internal]] as const) {
      const records = await consume({ topic, principal: 'admin', windowMs: WINDOW_MS });
      expect(records.map((r) => r.key), topic).not.toContain(row.aggregateid);
      expect(records.map((r) => r.headers.ce_id), topic).not.toContain(row.id);
    }
  });
});
