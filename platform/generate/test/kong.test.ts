import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildClients } from '../clients.ts';
import { DeclarationsError, loadDeclarations } from '../inputs.ts';
import { buildKong, kongPath } from '../kong.ts';
import { run } from '../main.ts';

const here = import.meta.dirname;
const repoRoot = resolve(here, '../../..');
const sampleText = readFileSync(join(here, 'fixtures/declarations/sample.json'), 'utf8');
const sample = () => loadDeclarations([{ path: 'sample.json', text: sampleText }]);
const withRoutes = (routes: object[]) => {
  const d = JSON.parse(sampleText);
  d.http.routes = routes;
  return JSON.stringify(d);
};
const route = (over: object) => ({
  method: 'GET', path: '/v1/x', timeoutMs: 15000, auth: 'internal', callers: 'person', public: false, idempotent: true, ...over,
});

describe('golden', () => {
  it('kong.yaml for the sample fixture matches the golden file', () => {
    expect(buildKong(sample())).toBe(readFileSync(join(here, 'golden/kong.yaml'), 'utf8'));
  });
  it('clients.json for the sample fixture matches the golden file', () => {
    expect(buildClients(sample())).toBe(readFileSync(join(here, 'golden/clients.json'), 'utf8'));
  });
});

describe('the sample route', () => {
  const doc = parse(buildKong(sample()));
  const svc = doc.services[0];
  const r = svc.routes[0];
  const post = r.plugins.find((p: any) => p.name === 'post-function').config.access[0] as string;
  const pre = r.plugins.find((p: any) => p.name === 'pre-function').config.access[0] as string;

  it('has explicit retries, timeouts of timeoutMs + 1000, and strip_path false', () => {
    expect(doc._format_version).toBe('3.0');
    expect(svc.name).toBe('sample-t15000');
    expect(svc.retries).toBe(0);
    expect(svc.read_timeout).toBe(16000);
    expect(svc.connect_timeout).toBe(16000);
    expect(svc.write_timeout).toBe(16000);
    expect(r.strip_path).toBe(false);
    expect(r.methods).toEqual(['GET']);
    expect(r.paths).toEqual(['~/v1/examples/(?<id>[^/]+)$']);
  });
  it('has an upstream with an active /readyz check and a passive 5xx check', () => {
    expect(doc.upstreams[0].name).toBe('sample');
    expect(doc.upstreams[0].healthchecks.active.http_path).toBe('/readyz');
    expect(doc.upstreams[0].healthchecks.passive.unhealthy.http_failures).toBe(3);
    expect(doc.upstreams[0].targets).toEqual([{ target: 'sample:8080' }]);
  });
  it('runs the five plugins, with local rate limiting', () => {
    expect(r.plugins.map((p: any) => p.name)).toEqual([
      'pre-function', 'rate-limiting', 'post-function', 'prometheus', 'opentelemetry',
    ]);
    expect(r.plugins[1].config.policy).toBe('local');
  });
  it('writes the route string into the post-function Lua, equal to the clients.json key', () => {
    expect(post).toContain('local ROUTE = "GET /v1/examples/{id}"');
    expect(post).not.toContain('__ROUTE__');
    expect(post).toContain('http://edge-auth:8080/v1/authorize');
    expect(post).toContain('set_timeout(2000)');
    const keys = Object.keys(JSON.parse(buildClients(sample())).routes);
    expect(keys).toEqual(['GET /v1/examples/{id}']);
    expect(/local ROUTE = "([^"]*)"/.exec(post)![1]).toBe(keys[0]);
  });
  it('strips Authorization, Cookie and x-chassis-* in pre-function', () => {
    expect(pre).toContain('["authorization"] = true');
    expect(pre).toContain('["cookie"] = true');
    expect(pre).toContain('"x-chassis-"');
  });
});

describe('route selection and grouping', () => {
  it('writes only internal routes callable by a person (person or both)', () => {
    const text = withRoutes([
      route({ path: '/v1/a' }),
      route({ path: '/v1/b', callers: 'service' }),
      route({ path: '/v1/c', callers: 'both' }),
      route({ path: '/livez', auth: 'none-internal' }),
    ]);
    const d = loadDeclarations([{ path: 's.json', text }]);
    expect(Object.keys(JSON.parse(buildClients(d)).routes)).toEqual(['GET /v1/a', 'GET /v1/c']);
    expect(buildKong(d)).not.toContain('/v1/b');
    expect(buildKong(d)).not.toContain('/livez');
  });
  it('makes one Kong Service per distinct timeout', () => {
    const d = loadDeclarations([{ path: 's.json', text: withRoutes([route({ path: '/v1/a' }), route({ path: '/v1/b', timeoutMs: 5000 })]) }]);
    const doc = parse(buildKong(d));
    expect(doc.services.map((s: any) => [s.name, s.read_timeout])).toEqual([['sample-t5000', 6000], ['sample-t15000', 16000]]);
  });
  it('turns templates into anchored regex paths', () => {
    expect(kongPath('/v1/a.b/{x}/c')).toBe('~/v1/a\\.b/(?<x>[^/]+)/c$');
    expect(kongPath('/')).toBe('~/$');
  });
  it('writes a bare file for no declarations', () => {
    expect(parse(buildKong([]))).toEqual({ _format_version: '3.0' });
    expect(JSON.parse(buildClients([]))).toEqual({ routes: {}, schemaVersion: 1 });
  });
  it('refuses two services declaring the same route', () => {
    const other = sampleText.replace('"name": "sample"', '"name": "other"');
    expect(() => buildClients(loadDeclarations([{ path: 'a', text: sampleText }, { path: 'b', text: other }]))).toThrow(/more than one/);
  });
});

describe('inputs validation', () => {
  const bad: [string, string, string][] = [
    ['unknown schemaVersion', sampleText.replace('"schemaVersion": 1', '"schemaVersion": 2'), 'unknown schemaVersion'],
    ['a public route', withRoutes([route({ public: true })]), '/http/routes/0'],
    ['an unknown field', sampleText.replace('"uses": []', '"uses": [], "extra": 1'), 'extra'],
    ['a missing timeout', withRoutes([{ ...route({}), timeoutMs: undefined }]), 'timeoutMs'],
    ['a bad path', withRoutes([route({ path: '/v1/bad path' })]), '/http/routes/0/path'],
    ['not JSON', '{', 'not valid JSON'],
  ];
  it.each(bad)('refuses %s', (_n, text, needle) => {
    expect(() => loadDeclarations([{ path: 'x.json', text }])).toThrow(DeclarationsError);
    expect(() => loadDeclarations([{ path: 'x.json', text }])).toThrow(needle);
  });
});

describe('generate from contracts/', () => {
  it('a declared route changed without regenerating fails --check', () => {
    mkdirSync(join(repoRoot, '.work'), { recursive: true });
    const root = mkdtempSync(join(repoRoot, '.work/gen-kong-'));
    mkdirSync(join(root, 'deploy'));
    mkdirSync(join(root, 'contracts/sample'), { recursive: true });
    cpSync(join(repoRoot, 'deploy/tenants.yaml'), join(root, 'deploy/tenants.yaml'));
    cpSync(join(here, 'fixtures/declarations/sample.json'), join(root, 'contracts/sample/declarations.json'));
    expect(run(root, [], () => {})).toBe(0);
    expect(readFileSync(join(root, 'kong/kong.yaml'), 'utf8')).toBe(readFileSync(join(here, 'golden/kong.yaml'), 'utf8'));
    expect(run(root, ['--check'], () => {})).toBe(0);
    writeFileSync(join(root, 'contracts/sample/declarations.json'), sampleText.replace('/v1/examples/{id}', '/v1/examples/{id}/more'));
    const lines: string[] = [];
    expect(run(root, ['--check'], (l) => lines.push(l))).toBe(1);
    expect(lines.join('\n')).toContain('kong/kong.yaml (differs)');
    expect(lines.join('\n')).toContain('edge-auth/clients.json (differs)');
  });
});
