import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildConnector, ReservedNameError } from '../connect.ts';
import { emitJson } from '../emit.ts';
import { generate } from '../main.ts';
import { eventsPair } from './events-pair.ts';
import { loadDeclarations, type Declarations } from '../inputs.ts';

const here = import.meta.dirname;
const fixture = (n: string) => ({ path: `${n}.json`, text: readFileSync(join(here, `fixtures/events/${n}.json`), 'utf8') });
const load = (...names: string[]) => loadDeclarations(names.map(fixture));
const golden = (n: string, out: string) => {
  const path = join(here, `golden/${n}`);
  if (process.env.UPDATE_GOLDEN) writeFileSync(path, out);
  return readFileSync(path, 'utf8');
};
const connector = (n: string) => buildConnector(load(n)[0]!);
const withEvents = (n: string, patch: (d: Declarations) => void): Declarations => {
  const d = structuredClone(load(n)[0]!);
  patch(d);
  return d;
};

describe('tracer: golden: connect for sample', () => {
  it('matches the golden file', () => {
    const out = emitJson(connector('sample'));
    expect(out).toBe(golden('connect-sample.json', out));
  });
  it('generate() writes connect/sample.json for a service that declares events', () => {
    const files = generate({ tenantsYaml: readFileSync(join(here, '../../../deploy/tenants.yaml'), 'utf8'), declarations: eventsPair() });
    expect(files.get('connect/sample.json')).toBe(emitJson(connector('sample')));
  });
});

describe('connector keys', () => {
  const c = connector('sample');
  it('has errors.tolerance none, heartbeat 60000 and the slot for the database', () => {
    expect(c['errors.tolerance']).toBe('none');
    expect(c['heartbeat.interval.ms']).toBe('60000');
    expect(c['slot.name']).toBe('cdc_sample');
    expect(c['database.user']).toBe('sample_cdc');
    expect(c['database.password']).toBe('${dir:/run/secrets:sample_cdc}');
  });
});

describe('cmd alternative', () => {
  it('cmd-alternative-only-with-targets', () => {
    expect(connector('sample')['predicates.isMine.pattern']).toBe(
      '^(ev\\.sample\\..+|audit\\.sample|__debezium-heartbeat\\.cdc\\.sample)$',
    );
    expect(connector('sample-cmd')['predicates.isMine.pattern']).toBe(
      '^(ev\\.sample-cmd\\..+|audit\\.sample-cmd|cmd\\.(a|b)|__debezium-heartbeat\\.cdc\\.sample-cmd)$',
    );
  });
  it('each isMine names only its own service', () => {
    const p = connector('sample-peer')['predicates.isMine.pattern']!;
    expect(p).not.toContain('sample\\.');
    expect(p).toContain('sample-peer');
  });
});

describe('hyphenated names', () => {
  it('golden: connect for sample-peer', () => {
    const c = connector('sample-peer');
    expect(c['database.dbname']).toBe('sample_peer');
    expect(c['slot.name']).toBe('cdc_sample_peer');
    expect(c['database.user']).toBe('sample_peer_cdc');
    expect(c['topic.prefix']).toBe('cdc.sample-peer');
    expect(c['predicates.isOutbox.pattern']).toBe('cdc\\.sample-peer\\.public\\.chassis_outbox');
    expect(c['transforms.source.value.literal']).toBe('sample-peer');
    const out = emitJson(c);
    expect(out).toBe(golden('connect-sample-peer.json', out));
  });
});

describe('placement', () => {
  it('placement has no whitespace', () => {
    const p = connector('sample')['transforms.outbox.table.fields.additional.placement']!;
    expect(p).toMatch(/^[^\s]+$/);
    for (const col of ['ce_subject', 'ce_time', 'ce_dataschema', 'ce_tenantid', 'ce_aggregateversion', 'ce_correlationid', 'ce_causationid', 'ce_traceparent', 'ce_authtype', 'ce_authid', 'ce_authclaims', 'ce_specversion', 'ce_id', 'ce_type']) {
      expect(p).toContain(col);
    }
  });
});

describe('refusals', () => {
  it('refuses-reserved-aggregate-and-bad-name', () => {
    expect(() => buildConnector(withEvents('sample', (d) => { d.events!.aggregates = ['audit']; }))).toThrow(ReservedNameError);
    expect(() => buildConnector(withEvents('sample', (d) => { d.service.name = 'problems'; }))).toThrow(ReservedNameError);
    expect(() => buildConnector(withEvents('sample', (d) => { d.service.name = 'Sample'; }))).toThrow(ReservedNameError);
    expect(() => buildConnector(withEvents('sample', (d) => { d.service.name = '9svc'; }))).toThrow(ReservedNameError);
  });
  it('the vendored schema refuses the same names at load time', () => {
    const bad = JSON.parse(fixture('sample').text);
    bad.service.name = 'Sample';
    expect(() => loadDeclarations([{ path: 'x.json', text: JSON.stringify(bad) }])).toThrow(/name/);
    const audit = JSON.parse(fixture('sample').text);
    audit.events.aggregates = ['audit'];
    expect(() => loadDeclarations([{ path: 'x.json', text: JSON.stringify(audit) }])).toThrow(/aggregates/);
  });
});

describe('services without events', () => {
  it('get no connect/ file', () => {
    const noEvents = JSON.parse(fixture('sample').text);
    delete noEvents.events;
    const files = generate({
      tenantsYaml: readFileSync(join(here, '../../../deploy/tenants.yaml'), 'utf8'),
      declarations: [{ path: 'sample.json', text: JSON.stringify(noEvents) }],
    });
    expect([...files.keys()].filter((k) => k.startsWith('connect/'))).toEqual([]);
  });
});
