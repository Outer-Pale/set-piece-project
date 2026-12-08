import { describe, expect, it } from 'vitest';
import { compose, KAFKA_TOOLS } from '../src/target.ts';

const ADMIN = '--bootstrap-server kafka:9092 --command-config /etc/kafka/admin.properties';

function kafkaTool(tool: string, args: string): string {
  const r = compose(['exec', '-T', KAFKA_TOOLS, 'bash', '-c', `/opt/kafka/bin/${tool} ${ADMIN} ${args}`]);
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

const retention = (topic: string) => kafkaTool('kafka-configs.sh', `--describe --entity-type topics --entity-name ${topic}`);

describe('kafka-init (clause 11)', () => {
  it('kafka-init-idempotent', () => {
    // The generated kafka/init.sh has already run once at bring-up; a second run must change nothing.
    const again = compose(['run', '--rm', '--no-deps', '-T', 'kafka-init'], undefined, 180_000);
    expect(again.status, again.stderr).toBe(0);

    expect(retention('ev.sample.example')).toMatch(/^\s*retention\.ms=-1 /m);
    expect(retention('audit.sample')).toMatch(/^\s*retention\.ms=-1 /m);
    expect(retention('cmd.sample-sink')).toMatch(/^\s*retention\.ms=2592000000 /m);
    expect(kafkaTool('kafka-topics.sh', '--describe --topic ev.sample.example')).toContain('PartitionCount: 3');
  });
});
