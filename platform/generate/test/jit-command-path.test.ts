import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildConnector } from '../connect.ts';
import { generate, readInputs } from '../main.ts';
import { loadDeclarations, readDeclarationFiles } from '../inputs.ts';

// 04-36: sample sends the fixture command to sample-sink. Each generated file carries one link of that path; if any
// link is missing the command is filtered by the connector, refused by Kafka, or dropped by the sink's sender check.
const repoRoot = join(import.meta.dirname, '../../..');
const decls = loadDeclarations(readDeclarationFiles(repoRoot));
const files = generate(readInputs(repoRoot));
const full = (p: string) => new RegExp(`^(?:${p})$`);
// 05-26: sample sends permissions.grant.v1 to permissions, whose cmd.permissions subscriber is plan 05-27. Until then
// permissions has no subscription and no svc-permissions principal; 05-27 removes this entry.
const AWAITING_SUBSCRIBER = new Set(['permissions']);

describe('jit: every declared command target is wired end to end in the generated files', () => {
  const pairs = decls.flatMap((s) => (s.events?.commandTargets ?? []).map((t) => [s.service.name, t] as const));

  it('the committed contracts declare at least one command path (sample to sample-sink)', () => {
    expect(pairs).toContainEqual(['sample', 'sample-sink']);
  });

  it.each(pairs)('%s -> %s', (sender, target) => {
    const t = decls.find((d) => d.service.name === target);
    expect(t, `${target} is not a declared service`).toBeDefined();
    // The target accepts the sender (platform/index.json is what the consumer's sender check reads).
    expect(t!.events?.acceptsCommandsFrom ?? []).toContain(sender);
    const index = JSON.parse(files.get('platform/index.json')!);
    expect(index.senders[target]).toContain(sender);
    // The target subscribes to its own cmd topic, and kafka-init creates it with the 30-day retention and lets the
    // target's principal read it.
    const topics = (t!.events?.subscriptions ?? []).map((s) => s.topic);
    const init = files.get('kafka/init.sh')!.split('\n');
    expect(init).toContain(`topic cmd.${target} 1 retention.ms=2592000000`);
    if (AWAITING_SUBSCRIBER.has(target)) {
      // Fails once the subscriber lands, so the entry is removed and the full check below applies.
      expect(topics, `${target} now subscribes to cmd.${target}: remove it from AWAITING_SUBSCRIBER`).not.toContain(`cmd.${target}`);
    } else {
      expect(topics).toContain(`cmd.${target}`);
      expect(init).toContain(`acl --allow-principal User:svc-${target} --operation Read --operation Describe --topic cmd.${target}`);
    }
    // The sender's connector lets cmd.<target> through; no other service's connector does.
    for (const d of decls.filter((x) => x.events)) {
      const mine = full(buildConnector(d)['predicates.isMine.pattern']!);
      const declares = (d.events!.commandTargets ?? []).includes(target);
      expect(mine.test(`cmd.${target}`), `${d.service.name} isMine on cmd.${target}`).toBe(declares);
    }
  });
});
