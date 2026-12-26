import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildClients } from '../clients.ts';
import { DeclarationsError, loadDeclarations } from '../inputs.ts';
import { buildKong, kongPath, RESET_ANSWER_AFTER_S } from '../kong.ts';
import { routeConstants } from './lua-decode.ts';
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
const edgeAuthText = readFileSync(join(here, 'fixtures/declarations/edge-auth.json'), 'utf8');
const route = (over: object) => ({
  method: 'GET', path: '/v1/x', timeoutMs: 15000, auth: 'internal', callers: 'person', public: false, idempotent: true, ...over,
});

describe('golden', () => {
  it('kong.yaml for the sample fixture matches the golden file', () => {
    expect(buildKong(sample())).toBe(readFileSync(join(here, 'golden/kong.yaml'), 'utf8'));
  });
  it('clients.json for the sample fixture matches the golden file', () => {
    const permissionsText = readFileSync(join(here, 'fixtures/declarations/permissions.json'), 'utf8');
    const callsSample = sampleText.replace('"calls": []', '"calls": ["permissions"]');
    const d = loadDeclarations([{ path: 'sample.json', text: callsSample }, { path: 'permissions.json', text: permissionsText }]);
    expect(buildClients(d)).toBe(readFileSync(join(here, 'golden/clients.json'), 'utf8'));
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
  });
  it('takes a stopped upstream out: active and passive unhealthy thresholds are set', () => {
    const hc = doc.upstreams[0].healthchecks;
    expect(hc.active.healthy).toEqual({ interval: 5, successes: 2 });
    expect(hc.active.unhealthy).toEqual({
      interval: 5, http_failures: 2, http_statuses: [500, 502, 503], tcp_failures: 2, timeouts: 2,
    });
    expect(hc.passive.unhealthy).toEqual({ http_failures: 3, http_statuses: [502, 504], tcp_failures: 2, timeouts: 2 });
    expect(doc.upstreams[0].targets).toEqual([{ target: 'sample:8080' }]);
  });
  it('runs the five plugins, with local rate limiting', () => {
    expect(r.plugins.map((p: any) => p.name)).toEqual([
      'pre-function', 'rate-limiting', 'post-function', 'prometheus', 'opentelemetry',
    ]);
    expect(r.plugins[1].config.policy).toBe('local');
    expect(r.plugins[3].config).toEqual({ status_code_metrics: true, latency_metrics: true });
  });
  it('writes the route string into the post-function Lua, equal to the clients.json key', () => {
    expect(routeConstants(post)).toEqual(['GET /v1/examples/{id}']);
    expect(post).not.toContain('__ROUTE__');
    expect(post).toContain('http://edge-auth:8080/v1/authorize');
    expect(post).toContain('set_timeout(2000)');
    const keys = Object.keys(JSON.parse(buildClients(sample())).routes);
    expect(keys).toEqual(['GET /v1/examples/{id}']);
    expect(routeConstants(post)[0]).toBe(keys[0]);
  });
  it('pre-function keeps an allow-list that names no identity header, and sets X-Forwarded-For itself', () => {
    expect(pre).toContain('local keep = {');
    for (const name of ['authorization', 'cookie', 'forwarded', 'x-forwarded-for']) expect(pre).not.toContain(`["${name}"] = true`);
    expect(pre).not.toMatch(/\["x-chassis/);
    expect(pre).toContain('ngx.var.upstream_x_forwarded_for = ngx.var.remote_addr');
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
    expect(doc.services.filter((s: any) => s.name !== 'keycloak').map((s: any) => [s.name, s.read_timeout])).toEqual([['sample-t5000', 6000], ['sample-t15000', 16000]]);
  });
  it('turns templates into anchored regex paths', () => {
    expect(kongPath('/v1/a.b/{x}/c')).toBe('~/v1/a\\.b/(?<x>[^/]+)/c$');
    expect(kongPath('/')).toBe('~/$');
  });
  it('writes only the Keycloak routes for no declarations', () => {
    const doc = parse(buildKong([]));
    expect(Object.keys(doc)).toEqual(['_format_version', 'services', 'routes']);
    expect(doc.routes.map((x: any) => x.name)).toEqual(['no-route-matched']);
    expect(doc.services.map((x: any) => x.name)).toEqual(['keycloak']);
    expect(JSON.parse(buildClients([]))).toEqual({ calls: {}, routes: {}, schemaVersion: 1 });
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
    cpSync(join(here, 'fixtures/compose.base.fixture.yaml'), join(root, 'compose.base.yaml'));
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

describe('which routes reach kong.yaml', () => {
  it('omits edge-auth none-internal routes, /livez, /readyz and service-only routes', () => {
    const d = loadDeclarations([
      { path: 'edge-auth.json', text: edgeAuthText },
      { path: 'sample.json', text: withRoutes([
        route({ path: '/livez', auth: 'internal', callers: 'both' }),
        route({ path: '/readyz', auth: 'internal', callers: 'both' }),
        route({ path: '/v1/svc', callers: 'service' }),
        route({ path: '/v1/ok' }),
      ]) },
    ]);
    const doc = parse(buildKong(d));
    const paths = doc.services.flatMap((x: any) => x.routes.flatMap((r: any) => r.paths));
    expect(paths.filter((p: string) => !p.startsWith('/realms/') && p !== '/resources/')).toEqual(['~/v1/ok$']);
    expect(doc.upstreams.map((u: any) => u.name)).toEqual(['sample']);
    expect(Object.keys(JSON.parse(buildClients(d)).routes)).toEqual(['GET /v1/ok']);
  });
  it('fails the run for a public route', () => {
    expect(() => loadDeclarations([{ path: 'p.json', text: withRoutes([route({ public: true })]) }])).toThrow(/http\/routes\/0\/public/);
  });
});

describe('hostile route templates', () => {
  const hostile = (path: string): any => {
    const d = sample()[0]!;
    return [{ ...d, http: { ...d.http, routes: [{ ...d.http.routes[0]!, path }] } }];
  };
  it.each(['/x"..os.exit()..', '/x\\y', '/x y', '/a.b'])('refuses %j with a named error', (path) => {
    expect(() => buildKong(hostile(path))).toThrow(/outside the allowed set/);
  });
  it('emits only \\ddd escapes and alphanumerics inside the ROUTE constant', () => {
    const post = parse(buildKong(sample())).services[0].routes[0].plugins.find((p: any) => p.name === 'post-function').config.access[0] as string;
    expect(/local ROUTE = "((?:[A-Za-z0-9]|\\\d{3})*)"/.test(post)).toBe(true);
  });
});

describe("Keycloak's routes (design-checkpoint 4.6)", () => {
  const kc = parse(buildKong(sample())).services.find((x: any) => x.name === 'keycloak');
  const routes = kc.routes as any[];
  it('has exactly the three scoped prefixes, and the forgotten-password form for its own limit', () => {
    expect(routes.flatMap((r) => r.paths).sort()).toEqual([
      '/realms/setpiece/login-actions/',
      '/realms/setpiece/login-actions/reset-credentials',
      '/realms/setpiece/protocol/openid-connect/',
      '/resources/',
    ]);
  });
  it('has rate-limiting and no identity Lua; only login-actions has a function, which evens out password resets (plan 1.5)', () => {
    for (const r of routes) {
      const evens = r.paths[0].startsWith('/realms/setpiece/login-actions/');
      expect(r.plugins.map((p: any) => p.name)).toEqual(evens ? ['rate-limiting', 'post-function'] : ['rate-limiting']);
      if (evens) {
        expect(r.plugins[1].config.access[0]).toContain(`local ANSWER_AFTER_S = ${RESET_ANSWER_AFTER_S}\n`);
        expect(r.plugins[1].config.access[0]).toContain('local AT_ONCE = 5 ');
        expect(r.plugins[1].config.access[0]).not.toContain('edge-auth');
      }
      expect(r.plugins[0].config.policy).toBe('local');
      expect(r.strip_path).toBe(false);
      const reset = r.paths[0].endsWith('/reset-credentials');
      expect(r.methods).toEqual(reset ? ['POST'] : undefined);
      expect(r.plugins[0].config).toMatchObject(reset ? { minute: 10, hour: 30 } : { minute: 600 });
    }
    expect(kc.host).toBe('keycloak');
    expect(kc.retries).toBe(0);
  });
  it('routes no admin, master realm or client registration path', () => {
    const matches = (url: string) =>
      routes.some((r) => (r.paths as string[]).some((p) => url.startsWith(p)));
    expect(matches('/realms/setpiece/protocol/openid-connect/token')).toBe(true);
    for (const url of ['/admin/realms', '/admin', '/realms/master/protocol/openid-connect/token',
      '/realms/setpiece/clients-registrations/default', '/realms/setpiece', '/realms/setpiecex/login-actions/x']) {
      expect(matches(url)).toBe(false);
    }
    expect(buildKong(sample())).not.toContain('/admin');
    expect(buildKong(sample())).not.toContain('/realms/master');
    expect(buildKong(sample())).not.toContain('clients-registrations');
  });
});
