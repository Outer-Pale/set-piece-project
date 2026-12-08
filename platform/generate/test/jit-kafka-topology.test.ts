import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildConnector } from '../connect.ts';
import { generate, readInputs } from '../main.ts';
import { heartbeatTopic, kafkaUser } from '../kafka-init.ts';
import { loadDeclarations, readDeclarationFiles } from '../inputs.ts';

// kafka/server.properties.tpl sets auto.create.topics.enable=false, so every topic a connector routes to and every topic a
// consumer reads must be created by the generated kafka/init.sh. A consumer's group id is its declared `subscriber`
// (chassis-events), and kafka-init grants each principal only the `<svc>.` group prefix, so every subscriber must fall
// under it. Checked over the committed contracts.
const repoRoot = join(import.meta.dirname, '../../..');
const decls = loadDeclarations(readDeclarationFiles(repoRoot));
const files = generate(readInputs(repoRoot));
const init = (files.get('kafka/init.sh') ?? '').split('\n');
const created = new Set(init.filter((l) => l.startsWith('topic ')).map((l) => l.split(' ')[1]!));
const full = (p: string) => new RegExp(`^(?:${p})$`);
const withEvents = decls.filter((d) => d.events !== undefined);

describe('jit: the Kafka topology closes over the committed contracts', () => {
  it('there is at least one events service and kafka/init.sh is generated', () => {
    expect(withEvents.length).toBeGreaterThan(0);
    expect(created.size).toBeGreaterThan(0);
  });

  it.each(withEvents.map((d) => [d.service.name, d] as const))(
    '%s: every topic its connector lets through is created',
    (_n, d) => {
      const e = d.events!;
      const mine = full(buildConnector(d)['predicates.isMine.pattern']!);
      const out = [
        ...e.aggregates.map((a) => `ev.${d.service.name}.${a}`),
        ...e.types.map((t) => `ev.${d.service.name}.${t.aggregate}`),
        `audit.${d.service.name}`,
        heartbeatTopic(d.service.name),
        ...e.commandTargets.map((t) => `cmd.${t}`),
      ];
      for (const t of out) {
        expect(mine.test(t), `${t} passes isMine`).toBe(true);
        expect(created.has(t), `kafka/init.sh creates ${t}`).toBe(true);
      }
    },
  );

  it.each(withEvents.map((d) => [d.service.name, d] as const))(
    '%s: every subscribed topic is created and readable, and every subscriber is inside the granted group prefix',
    (_n, d) => {
      const svc = d.service.name;
      for (const s of d.events!.subscriptions) {
        expect(created.has(s.topic), `kafka/init.sh creates ${s.topic}`).toBe(true);
        expect(init).toContain(`acl --allow-principal User:${kafkaUser(svc)} --operation Read --operation Describe --topic ${s.topic}`);
        expect(s.subscriber.startsWith(`${svc}.`), `subscriber ${s.subscriber} starts with ${svc}.`).toBe(true);
      }
      if (d.events!.subscriptions.length > 0) {
        expect(init).toContain(`acl --allow-principal User:${kafkaUser(svc)} --operation Read --group ${svc}. --resource-pattern-type prefixed`);
      }
    },
  );

  it('every sender in platform/index.json can actually send there: its connector lets cmd.<target> through', () => {
    const index = JSON.parse(files.get('platform/index.json')!) as { senders: Record<string, string[]> };
    for (const [target, senders] of Object.entries(index.senders)) {
      for (const sender of senders) {
        const d = decls.find((x) => x.service.name === sender);
        expect(d?.events, `${sender} declares events`).toBeDefined();
        expect(d!.events!.commandTargets, `${sender} targets ${target}`).toContain(target);
        expect(full(buildConnector(d!)['predicates.isMine.pattern']!).test(`cmd.${target}`)).toBe(true);
      }
    }
  });
});
