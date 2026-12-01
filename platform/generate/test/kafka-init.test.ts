import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { eventsPair } from './events-pair.ts';
import { generate } from '../main.ts';
import { buildKafkaInit } from '../kafka-init.ts';
import { loadDeclarations, type Declarations } from '../inputs.ts';

const here = import.meta.dirname;
const fixture = (n: string) => ({ path: `${n}.json`, text: readFileSync(join(here, `fixtures/events/${n}.json`), 'utf8') });
const load = (...names: string[]) => loadDeclarations(names.map(fixture));
const golden = (n: string, out: string) => {
  const path = join(here, `golden/${n}`);
  if (process.env.UPDATE_GOLDEN) writeFileSync(path, out);
  return readFileSync(path, 'utf8');
};
const script = (...names: string[]) => buildKafkaInit(load(...names));
const lines = (s: string) => s.split('\n');
const patched = (n: string, patch: (d: Declarations) => void): Declarations => {
  const d = structuredClone(load(n)[0]!);
  patch(d);
  return d;
};

describe('tracer: golden: kafka init for sample', () => {
  it('matches the golden file', () => {
    const out = script('sample');
    expect(out).toBe(golden('kafka-init.sh', out));
  });
  it('generate() writes kafka/init.sh before compose.services.yaml, and only when a service has events', () => {
    const yaml = readFileSync(join(here, '../../../deploy/tenants.yaml'), 'utf8');
    const files = generate({ tenantsYaml: yaml, declarations: eventsPair() });
    expect(files.get('kafka/init.sh')).toBe(buildKafkaInit(loadDeclarations(eventsPair())));
    expect([...files.keys()].indexOf('kafka/init.sh')).toBeLessThan([...files.keys()].indexOf('compose.services.yaml'));
  });
  it('no events, no script', () => {
    const d = patched('sample', (x) => {
      delete x.events;
    });
    const yaml = readFileSync(join(here, '../../../deploy/tenants.yaml'), 'utf8');
    const files = generate({
      tenantsYaml: yaml,
      declarations: [{ path: 'sample.json', text: JSON.stringify(d) }],
    });
    expect(files.has('kafka/init.sh')).toBe(false);
  });
  it('has the cmd retention of 30 days when a service receives commands (D-19)', () => {
    expect(script('sample')).toContain('retention.ms=2592000000');
  });
});

describe('topics', () => {
  const s = script('sample');
  it('creates ev, audit and heartbeat topics with the stated partitions and retention', () => {
    expect(s).toContain('topic ev.sample.example 3 retention.ms=-1,retention.bytes=-1');
    expect(s).toContain('topic audit.sample 1 retention.ms=-1,retention.bytes=-1');
    expect(s).toContain('topic __debezium-heartbeat.cdc.sample 1 retention.ms=3600000');
    expect(s).toContain('topic cmd.sample 1 retention.ms=2592000000');
  });
  it('re-applied configs: the topic function creates if absent and then always alters the config (Pitfall 6)', () => {
    const fn = s.slice(s.indexOf('topic() {'), s.indexOf('acl() {'));
    expect(fn).toMatch(/--create --if-not-exists/);
    expect(fn.indexOf('--create')).toBeLessThan(fn.indexOf('--alter'));
    expect(fn).toContain('--add-config "$3"');
    // every created topic goes through that function: no direct kafka-topics call elsewhere
    expect(s.split('kafka-topics.sh')).toHaveLength(2);
  });
  it('a command target gets its cmd topic even when it declares no events', () => {
    const d = patched('sample', (x) => {
      x.events!.commandTargets = ['sample-sink'];
    });
    expect(buildKafkaInit([d])).toContain('topic cmd.sample-sink 1 retention.ms=2592000000');
  });
  it('a service with no commands in or out gets no cmd topic', () => {
    const d = patched('sample', (x) => {
      x.events!.commands = [];
      x.events!.acceptsCommandsFrom = [];
    });
    expect(buildKafkaInit([d])).not.toContain('topic cmd.');
  });
  it('hyphenated: sample-peer gets ev.sample-peer.<agg>, user svc-sample-peer and group prefix sample-peer.', () => {
    const d = patched('sample-peer', (x) => {
      x.events!.subscriptions = [{ subscriber: 'sample-peer.example', topic: 'ev.sample.example', mode: 'inTransaction', types: [] }];
    });
    const out = buildKafkaInit([d]);
    expect(out).toContain('topic ev.sample-peer.example 3');
    expect(out).toContain('--entity-name svc-sample-peer');
    expect(out).toContain('--group sample-peer. --resource-pattern-type prefixed');
    expect(out).toContain('/run/secrets/svc-sample-peer');
  });
});

describe('principals', () => {
  const s = script('sample');
  const aclLines = lines(s).filter((l) => l.startsWith('acl '));
  it('svc-sample reads its subscribed topic and its own group prefix', () => {
    expect(aclLines).toContain('acl --allow-principal User:svc-sample --operation Read --operation Describe --topic ev.sample.example');
    expect(aclLines).toContain('acl --allow-principal User:svc-sample --operation Read --group sample. --resource-pattern-type prefixed');
  });
  it('no write for services: no svc- principal gets Write, Create, Alter, All or Delete', () => {
    const svc = aclLines.filter((l) => l.includes('User:svc-'));
    expect(svc.length).toBeGreaterThan(0);
    for (const l of svc) expect(l).not.toMatch(/--operation (Write|Create|Alter|All|Delete|AlterConfigs|IdempotentWrite)/i);
    expect(s).not.toMatch(/User:svc-\S+ .*--operation (Write|Create|Alter|All|Delete)/i);
  });
  it('connect-producer heartbeat ACL: exactly one Write and Describe grant per events-using service, on its heartbeat topic', () => {
    const two = script('sample', 'sample-peer');
    const grants = lines(two).filter((l) => l.includes('User:connect-producer'));
    expect(grants).toEqual([
      'acl --allow-principal User:connect-producer --operation Write --operation Describe --topic __debezium-heartbeat.cdc.sample',
      'acl --allow-principal User:connect-producer --operation Write --operation Describe --topic __debezium-heartbeat.cdc.sample-peer',
    ]);
  });
  it('a service with no subscription gets no user', () => {
    const out = script('sample-peer');
    expect(out).not.toContain('svc-sample-peer');
    expect(out).not.toContain('--entity-type users');
  });
  it('reads the password from the mounted secret at run time, never a literal', () => {
    expect(s).toContain('SCRAM-SHA-512=[password=$(cat /run/secrets/svc-sample)]');
  });
});
