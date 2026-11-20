// Spike, first run: does a maintained Kafka client with no native add-on run on Node.js 26 against this broker?
// Run inside the spike's platform network, after creating the topic spike.client:
//   docker run --rm --network adr-capacity-spike_platform -v "$PWD/client-test.mjs:/work/client-test.mjs:ro" -w /work/run \
//     node:26-alpine sh -c "cp ../client-test.mjs . && npm init -y >/dev/null && npm install --silent @platformatic/kafka@2.17.0 && node client-test.mjs"
import { Consumer, Producer, stringDeserializers, stringSerializers } from '@platformatic/kafka';

const producer = new Producer({ clientId: 'spike', bootstrapBrokers: ['kafka:9092'], serializers: stringSerializers });
await producer.send({ messages: [{ topic: 'spike.client', key: 'k1', value: 'hello', headers: { ce_id: 'abc' } }] });
await producer.close();

const consumer = new Consumer({ groupId: 'spike-group', clientId: 'spike', bootstrapBrokers: ['kafka:9092'], deserializers: stringDeserializers });
const stream = await consumer.consume({ topics: ['spike.client'], mode: 'earliest', autocommit: false });
let count = 0;
const timer = setTimeout(async () => {
  await consumer.close(true);
  console.log(`received ${count} on node ${process.version}`);
  process.exit(count >= 1 ? 0 : 1);
}, 8000);
for await (const message of stream) {
  count += 1;
  console.log(message.topic, message.key, message.value.slice(0, 40), [...message.headers.keys()].length, 'headers');
  await message.commit();
}
clearTimeout(timer);
