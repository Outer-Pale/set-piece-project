// K-5: read ev.spike.example as the read-only principal svc-spike, until the record whose ce_id is argv[2].
import { readFileSync } from 'node:fs';
import { Consumer, MessagesStreamModes, SASLMechanisms, stringDeserializers } from '@platformatic/kafka';

const want = process.argv[2];
const consumer = new Consumer({
  clientId: 'svc-spike-k5',
  groupId: `svc-spike-k5-${Date.now()}`,
  bootstrapBrokers: ['kafka:9092'],
  sasl: {
    mechanism: SASLMechanisms.SCRAM_SHA_512,
    username: 'svc-spike',
    password: () => readFileSync('/run/secrets/kafka_svc_spike', 'utf8'),
  },
  deserializers: stringDeserializers,
});
const timer = setTimeout(async () => { console.error('timeout: no record with ce_id ' + want); await consumer.close(true); process.exit(1); }, 60000);

const stream = await consumer.consume({ topics: ['ev.spike.example'], mode: MessagesStreamModes.EARLIEST, autocommit: false });
for await (const m of stream) {
  const headers = Object.fromEntries([...m.headers].map(([k, v]) => [String(k), v == null ? null : String(v)]));
  console.log(JSON.stringify({ key: m.key, value: m.value, headers }));
  if (headers.ce_id === want) break;
}
clearTimeout(timer);
await consumer.close(true);
