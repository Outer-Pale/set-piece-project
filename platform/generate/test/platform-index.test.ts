import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildCompose } from '../compose.ts';
import { generate } from '../main.ts';
import { loadDeclarations } from '../inputs.ts';
import { moduleTypes } from '../fga.ts';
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

const MODEL = 'src/authz/model.fga';
const baseFga = readFileSync(join(here, '../../../fga/base.fga'), 'utf8');
/** A declaration set with a model module: `name` from the plain sample fixture, plus authz. */
function withAuthz(name: string): { path: string; text: string } {
  const d = JSON.parse(read('fixtures/declarations/sample.json'));
  d.service.name = name;
  for (const r of d.http.routes) r.path = r.path.replace('/v1/examples', `/v1/${name}-examples`);
  d.authz = { model: MODEL, relations: [{ type: `${name.replaceAll('-', '_')}_example`, relation: 'can_read', sensitive: false }] };
  return { path: `contracts/${name}/declarations.json`, text: JSON.stringify(d) };
}
const modules = (over: Record<string, string> = {}): Record<string, string> => ({
  'fga/base.fga': baseFga,
  'services/sample/src/authz/model.fga': read('fixtures/fga/sample.fga'),
  'services/sample-sink/src/authz/model.fga': read('fixtures/fga/sample-sink.fga'),
  ...over,
});
const readIn = (files: Record<string, string>) => (p: string): string => {
  const t = files[p];
  if (t === undefined) throw new Error(`ENOENT: ${p}`);
  return t;
};

// sample (events, accepts sample-peer) and sample-peer from the pair, plus sample-sink; sample and sample-sink carry model modules.
const goldenDecls = loadDeclarations([...eventsPair(), withAuthz('sample-sink')].map((f) => {
  if (f.path !== 'sample.json') return f;
  const d = JSON.parse(f.text);
  d.authz = { model: MODEL, relations: [{ type: 'sample_example', relation: 'can_read', sensitive: false }] };
  return { path: f.path, text: JSON.stringify(d) };
}));
const goldenOwned = moduleTypes(goldenDecls, readIn(modules()));

describe('golden: platform index', () => {
  const out = buildPlatformIndex(goldenDecls, tenants, goldenOwned);
  it('matches the golden file', () => {
    expect(out).toBe(golden('platform-index.json', out));
  });
  it('has the tenant ids, the declared senders and the owned types, keys sorted', () => {
    const j = JSON.parse(out);
    expect(Object.keys(j)).toEqual(['ownedTypes', 'senders', 'tenants']);
    expect(j.tenants).toEqual(tenants.tenants.map((t) => t.id));
    expect(j.senders).toEqual({ sample: ['sample-peer'] });
    expect(j.ownedTypes).toEqual({ sample: ['sample_example'], 'sample-sink': ['sample_sink_item'] });
  });
  it('platform-index: ownedTypes from model modules', () => {
    expect(goldenOwned).toEqual({ sample: ['sample_example'], 'sample-sink': ['sample_sink_item'] });
  });
  it('has an empty ownedTypes when no module is given', () => {
    expect(JSON.parse(buildPlatformIndex(decls, tenants)).ownedTypes).toEqual({});
  });
  it('generate() writes it before compose.services.yaml, with no events too', () => {
    const files = generate({ tenantsYaml, declarations: eventsPair() });
    expect(files.get('platform/index.json')).toBe(buildPlatformIndex(decls, tenants));
    const keys = [...files.keys()];
    expect(keys.indexOf('platform/index.json')).toBeLessThan(keys.indexOf('compose.services.yaml'));
    expect(JSON.parse(generate({ tenantsYaml }).get('platform/index.json')!).senders).toEqual({});
    const authz = generate({ tenantsYaml, declarations: [withAuthz('sample'), withAuthz('sample-sink')], readFile: readIn(modules()) });
    expect(JSON.parse(authz.get('platform/index.json')!).ownedTypes).toEqual({
      sample: ['sample_example'],
      'sample-sink': ['sample_sink_item'],
    });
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

describe('ownership refusals (D-20, Pitfall 6)', () => {
  const two = loadDeclarations([withAuthz('sample'), withAuthz('sample-sink')]);
  const owned = (o: Record<string, string[]>) => () => buildPlatformIndex(two, tenants, o);
  it('owned-foreign-prefix-refused: a sample module defining sample_sink_x is refused', () => {
    expect(owned({ sample: ['sample_example', 'sample_sink_x'] })).toThrow(/sample defines type "sample_sink_x".*sample-sink/);
  });
  it('owned-wrong-prefix-refused: a sample module defining other_thing is refused', () => {
    expect(owned({ sample: ['other_thing'] })).toThrow(/sample defines type "other_thing".*none/);
  });
  it('owned-duplicate-refused: two modules defining one type are refused, naming both', () => {
    expect(owned({ sample: ['sample_sink'], 'sample-sink': ['sample_sink'] })).toThrow(
      /"sample_sink" is defined by more than one module: sample, sample-sink/,
    );
  });
  it('owned-base-types-unowned: tenant, floor, user, app appear in no ownedTypes list', () => {
    const extending = modules({
      'services/sample/src/authz/model.fga':
        'module sample\nextend type tenant\n  relations\n    define sample_viewer: [user]\ntype sample_example\n  relations\n    define tenant: [tenant]\n',
    });
    const o = moduleTypes(loadDeclarations([withAuthz('sample')]), readIn(extending));
    expect(o).toEqual({ sample: ['sample_example'] });
    const all = Object.values(JSON.parse(buildPlatformIndex(goldenDecls, tenants, goldenOwned)).ownedTypes).flat();
    for (const t of ['tenant', 'floor', 'user', 'app']) expect(all).not.toContain(t);
    expect(owned({ sample: ['tenant'] })).toThrow(/sample defines type "tenant"/);
  });
});

describe("the organisation type is people's (plan 3.1)", () => {
  const people = withAuthz('people');
  const types = (files: Parameters<typeof loadDeclarations>[0], owned: Record<string, string[]>) =>
    JSON.parse(buildPlatformIndex(loadDeclarations(files), tenants, owned)).ownedTypes;
  it('gives tenant to people, beside any type of its own, and to nobody else', () => {
    expect(types([people, withAuthz('sample')], { sample: ['sample_example'] })).toEqual({ people: ['tenant'], sample: ['sample_example'] });
    expect(types([people], { people: ['people_invite'] })).toEqual({ people: ['people_invite', 'tenant'] });
  });
  it('gives it to nobody while people declares no authz', () => {
    const d = JSON.parse(people.text);
    delete d.authz;
    expect(types([{ path: people.path, text: JSON.stringify(d) }, withAuthz('sample')], { sample: ['sample_example'] })).toEqual({ sample: ['sample_example'] });
  });
});

describe('senders for permissions (Pitfall 14)', () => {
  const sample = (targets: string[]) => {
    const d = JSON.parse(read('fixtures/events/sample.json'));
    d.events.acceptsCommandsFrom = [];
    d.events.commandTargets = targets;
    return { path: 'sample.json', text: JSON.stringify(d) };
  };
  const permissions = (from: string[]) => {
    const d = JSON.parse(read('fixtures/events/sample-peer.json'));
    d.service.name = 'permissions';
    d.http.routes = d.http.routes.map((r: { path: string }) => ({ ...r, path: r.path.replace('/v1/examples/', '/v1/grants/') }));
    d.events.acceptsCommandsFrom = from;
    return { path: 'permissions.json', text: JSON.stringify(d) };
  };
  it('senders-permissions-covers-targets: sample targeting permissions generates senders.permissions = [sample]', () => {
    const ds = loadDeclarations([sample(['permissions']), permissions(['sample'])]);
    expect(JSON.parse(buildPlatformIndex(ds, tenants)).senders).toEqual({ permissions: ['sample'] });
  });
  it('senders-permissions-missing-refused: permissions not accepting sample is refused, naming sample', () => {
    const ds = loadDeclarations([sample(['permissions']), permissions([])]);
    expect(() => buildPlatformIndex(ds, tenants)).toThrow(/^sample list permissions in events\.commandTargets.*does not name it/);
  });
});
