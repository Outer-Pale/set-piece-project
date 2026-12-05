import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildConnector } from '../connect.ts';
import { heartbeatTopic } from '../kafka-init.ts';
import { loadDeclarations, readDeclarationFiles } from '../inputs.ts';

// The connector's TopicNameMatches predicates are full-string matches (Java Matcher.matches()). These patterns use only
// syntax JavaScript reads the same way, so the generated strings are compiled here and run against topic names.
const repoRoot = join(import.meta.dirname, '../../..');
const decls = loadDeclarations(readDeclarationFiles(repoRoot));
const byName = (n: string) => {
  const d = decls.find((x) => x.service.name === n);
  if (!d) throw new Error(`contracts/${n}/declarations.json is missing`);
  return d;
};
const full = (p: string) => new RegExp(`^(?:${p})$`);

describe('jit: isMine lets through only the service\'s own topics, with the hyphenated neighbour sample-sink present', () => {
  const sample = buildConnector(byName('sample'));
  const sink = buildConnector(byName('sample-sink'));
  const mineSample = full(sample['predicates.isMine.pattern']!);
  const mineSink = full(sink['predicates.isMine.pattern']!);

  it('sample: its own ev, audit, heartbeat and declared cmd target pass', () => {
    for (const t of ['ev.sample.example', 'audit.sample', 'cmd.sample-sink', heartbeatTopic('sample')]) {
      expect(mineSample.test(t), t).toBe(true);
    }
  });

  it('sample: another service\'s topics, an undeclared cmd target and look-alike names are dropped', () => {
    for (const t of [
      'ev.sample-sink.example',
      'audit.sample-sink',
      'ev.samplex.example',
      'evXsample.example',
      'ev.sample.',
      'audit.samplex',
      'cmd.sample',
      'cmd.sample-sinkx',
      'cmd.other',
      heartbeatTopic('sample-sink'),
      'xev.sample.example',
    ]) {
      expect(mineSample.test(t), t).toBe(false);
    }
  });

  it('sample-sink declares no command target, so no cmd topic passes its filter', () => {
    for (const t of ['ev.sample-sink.example', 'audit.sample-sink', heartbeatTopic('sample-sink')]) {
      expect(mineSink.test(t), t).toBe(true);
    }
    for (const t of ['cmd.sample-sink', 'cmd.sample', 'ev.sample.example', 'audit.sample']) {
      expect(mineSink.test(t), t).toBe(false);
    }
  });

  it('isOutbox matches only the service\'s own outbox change topic, and the heartbeat Debezium writes passes isMine', () => {
    expect(full(sample['predicates.isOutbox.pattern']!).test('cdc.sample.public.chassis_outbox')).toBe(true);
    expect(full(sample['predicates.isOutbox.pattern']!).test('cdc.sample-sink.public.chassis_outbox')).toBe(false);
    expect(full(sink['predicates.isOutbox.pattern']!).test('cdc.sample-sink.public.chassis_outbox')).toBe(true);
    for (const c of [sample, sink]) {
      // Debezium names its heartbeat topic __debezium-heartbeat.<topic.prefix>; kafka-init grants the producer that name.
      const hb = `__debezium-heartbeat.${c['topic.prefix']}`;
      expect(full(c['predicates.isMine.pattern']!).test(hb), hb).toBe(true);
    }
    expect(heartbeatTopic('sample-sink')).toBe(`__debezium-heartbeat.${sink['topic.prefix']}`);
  });
});
