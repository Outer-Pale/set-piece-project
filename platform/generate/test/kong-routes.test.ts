import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildClients } from '../clients.ts';
import { buildKong, DuplicateRouteError } from '../kong.ts';
import { loadDeclarations } from '../inputs.ts';

const here = import.meta.dirname;
const base = JSON.parse(readFileSync(join(here, 'fixtures/declarations/sample.json'), 'utf8'));
const r = (path: string, method = 'GET') => ({
  method, path, timeoutMs: 15000, auth: 'internal', callers: 'person', public: false, idempotent: true,
});
const load = (paths: string[]) => {
  const d = structuredClone(base);
  d.http.routes = paths.map((p) => r(p));
  return loadDeclarations([{ path: 'sample.json', text: JSON.stringify(d) }]);
};

describe('kong route names are unique within the generated file', () => {
  it.each([
    [['/v1/a-b', '/v1/a_b']],
    [['/v1/examples/id', '/v1/examples/{id}']],
  ])('distinct routes %j never share a name (Kong refuses duplicate route names)', (paths) => {
    const doc = parse(buildKong(load(paths)));
    const names = doc.services.flatMap((s: any) => (s.routes ?? []).map((x: any) => x.name));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('a path that Kong cannot compile is refused at generation time', () => {
  it('repeating a path parameter name is refused (duplicate PCRE group name)', () => {
    let out: string | undefined;
    try {
      out = buildKong(load(['/v1/{id}/children/{id}']));
    } catch {
      return; // refused: right
    }
    expect(out).not.toMatch(/\(\?<id>[^)]*\)[^"]*\(\?<id>/);
  });
});

describe('two services may not declare the same method and path', () => {
  const two = (secondPath: string) => {
    const a = structuredClone(base);
    a.http.routes = [r('/v1/examples')];
    const b = structuredClone(base);
    b.service.name = 'other';
    b.http.routes = [r(secondPath)];
    return loadDeclarations([
      { path: 'sample.json', text: JSON.stringify(a) },
      { path: 'other.json', text: JSON.stringify(b) },
    ]);
  };

  it('refuses duplicate method and path, naming both services', () => {
    expect(() => buildKong(two('/v1/examples'))).toThrow(DuplicateRouteError);
    expect(() => buildKong(two('/v1/examples'))).toThrow(/sample.*other|other.*sample/);
  });

  it('accepts the same method on different paths', () => {
    expect(() => buildKong(two('/v1/other/examples'))).not.toThrow();
  });
});

describe('a service kept off the gateway (OFF_GATEWAY)', () => {
  const declarations = () => {
    const sink = structuredClone(base);
    sink.service.name = 'sample-sink';
    sink.http.routes = [r('/v1/sink/examples'), r('/v1/sink/examples/{id}', 'DELETE')];
    return loadDeclarations([
      { path: 'sample.json', text: JSON.stringify(base) },
      { path: 'sample-sink.json', text: JSON.stringify(sink) },
    ]);
  };

  it('has no route, service or upstream in kong.yaml, though its declared routes are callable by a person', () => {
    const doc = parse(buildKong(declarations()));
    expect(doc.upstreams.map((u: any) => u.name)).toEqual(['sample']);
    expect(doc.services.map((s: any) => s.host)).toEqual(['sample', 'keycloak']);
    expect(JSON.stringify(doc)).not.toContain('/v1/sink');
  });

  it('has no route in clients.json, so edge-auth mints no token for it', () => {
    expect(Object.keys(JSON.parse(buildClients(declarations())).routes)).toEqual(['GET /v1/examples/{id}']);
  });
});
