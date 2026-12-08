// K-5: svc-spike must not be able to produce. Exit 0 with REFUSED <code> when Kafka refuses.
import { readFileSync } from 'node:fs';
import { Producer, SASLMechanisms, stringSerializers } from '@platformatic/kafka';

const producer = new Producer({
  clientId: 'svc-spike-k5-producer',
  bootstrapBrokers: ['kafka:9092'],
  sasl: {
    mechanism: SASLMechanisms.SCRAM_SHA_512,
    username: 'svc-spike',
    password: () => readFileSync('/run/secrets/kafka_svc_spike', 'utf8'),
  },
  serializers: stringSerializers,
  retries: 0,
});
const refusals = ['TOPIC_AUTHORIZATION_FAILED', 'CLUSTER_AUTHORIZATION_FAILED', 'TRANSACTIONAL_ID_AUTHORIZATION_FAILED'];
const codes = (e) => {
  const out = [];
  const walk = (x) => { if (!x) return; if (x.apiId) out.push(x.apiId); if (x.code) out.push(x.code); for (const k of ['errors', 'cause']) [].concat(x[k] || []).forEach(walk); };
  walk(e);
  return out;
};
let rc;
try {
  await producer.send({ messages: [{ topic: 'ev.spike.example', key: 'k5', value: '{"forged":true}' }] });
  console.log('PRODUCED');
  rc = 1;
} catch (e) {
  const found = codes(e);
  const hit = found.find((c) => refusals.includes(c));
  if (hit) { console.log('REFUSED ' + hit); rc = 0; } else { console.log('ERROR ' + (found.join(',') || e.message)); rc = 2; }
}
await producer.close().catch(() => {});
process.exit(rc);
