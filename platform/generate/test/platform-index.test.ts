import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildCompose } from '../compose.ts';
import { generate } from '../main.ts';
import { loadDeclarations } from '../inputs.ts';
import { buildPlatformIndex } from '../platform-index.ts';
import { eventsPair } from './events-pair.ts';
import { loadTenants } from '../tenants.ts';

const here = import.meta.dirname;
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');
const events = (n: string) => ({ path: `${n}.json`, text: read(`fixtures/events/${n}.json`) });
const tenantsYaml = read('../../../deploy/tenants.yaml');
const tenants = loadTenants(tenantsYaml);
const golden = (n: string, out: string) => {
  const path = join(here, `golden/${n}`);
  if (process.env.UPDATE_GOLDEN) writeFileSync(path, out);
  return readFileSync(path, 'utf8');
};
// sample accepts commands from sample-peer (fixtures/events), so the pair gives one non-empty sender entry.
const decls = loadDeclarations(eventsPair());

describe('golden: platform index', () => {
  const out = buildPlatformIndex(decls, tenants);
  it('matches the golden file', () => {
    expect(out).toBe(golden('platform-index.json', out));
  });
  it('has the tenant ids, the declared senders and an empty ownedTypes, keys sorted', () => {
    const j = JSON.parse(out);
    expect(Object.keys(j)).toEqual(['ownedTypes', 'senders', 'tenants']);
    expect(j.tenants).toEqual(tenants.tenants.map((t) => t.id));
    expect(j.senders).toEqual({ sample: ['sample-peer'] });
    expect(j.ownedTypes).toEqual({});
  });
  it('generate() writes it before compose.services.yaml, with no events too', () => {
    const files = generate({ tenantsYaml, declarations: eventsPair() });
    expect(files.get('platform/index.json')).toBe(out);
    const keys = [...files.keys()];
    expect(keys.indexOf('platform/index.json')).toBeLessThan(keys.indexOf('compose.services.yaml'));
    expect(JSON.parse(generate({ tenantsYaml }).get('platform/index.json')!).senders).toEqual({});
  });
});

describe('undeclared sender refused (T-04-43)', () => {
  it('throws when acceptsCommandsFrom names no declared service', () => {
    expect(() => buildPlatformIndex(loadDeclarations([events('sample')]), tenants)).toThrow(/sample-peer.*not a declared service/);
  });
});

describe('index mounted everywhere (D-23, E7-G-9)', () => {
  const files = generate({ tenantsYaml, declarations: eventsPair() });
  const doc = parse(files.get('compose.services.yaml')!);
  const mount = { type: 'bind', source: './platform/index.json', target: '/etc/chassis/platform/index.json', read_only: true };
  it('mounts it read-only in every generated service entry', () => {
    for (const n of ['sample', 'sample-peer']) expect(doc.services[n].volumes).toContainEqual(mount);
  });
  it('changes every service hash label when the index changes', () => {
    const ds = loadDeclarations(eventsPair());
    const a = parse(buildCompose(ds, (p) => (p === 'platform/index.json' ? 'a' : `${p}\n`)));
    const b = parse(buildCompose(ds, (p) => (p === 'platform/index.json' ? 'b' : `${p}\n`)));
    for (const n of ['sample', 'sample-peer']) {
      expect(a.services[n].labels['setpiece.config-hash']).not.toBe(b.services[n].labels['setpiece.config-hash']);
    }
  });
  it('keeps edge-auth mounts and adds the index to its hash too', () => {
    const edge = loadDeclarations([{ path: 'edge-auth.json', text: read('fixtures/compose-db/edge-auth.json') }]);
    const f = (idx: string) => parse(buildCompose(edge, (p) => (p === 'platform/index.json' ? idx : `${p}\n`))).services['edge-auth'];
    expect(f('a').volumes).toHaveLength(3);
    expect(f('a').volumes).toContainEqual(mount);
    expect(f('a').labels['setpiece.config-hash']).not.toBe(f('b').labels['setpiece.config-hash']);
  });
});
