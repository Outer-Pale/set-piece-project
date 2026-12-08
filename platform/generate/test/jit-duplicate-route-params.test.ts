import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildKong, DuplicateRouteError } from '../kong.ts';
import { generate } from '../main.ts';
import { loadDeclarations } from '../inputs.ts';

const here = import.meta.dirname;
const base = JSON.parse(readFileSync(join(here, 'fixtures/declarations/sample.json'), 'utf8'));
const route = (path: string, method = 'GET') => ({
  method, path, timeoutMs: 15000, auth: 'internal', callers: 'person', public: false, idempotent: true,
});
const pair = (first: ReturnType<typeof route>, second: ReturnType<typeof route>) => {
  const a = structuredClone(base);
  a.http.routes = [first];
  const b = structuredClone(base);
  b.service.name = 'sample-sink';
  b.http.routes = [second];
  return [
    { path: 'sample.json', text: JSON.stringify(a) },
    { path: 'sample-sink.json', text: JSON.stringify(b) },
  ];
};

describe('jit: duplicate routes ignore path parameter names', () => {
  it('/v1/examples/{id} and /v1/examples/{key} with the same method are one route to Kong, so they are refused', () => {
    const files = pair(route('/v1/examples/{id}'), route('/v1/examples/{key}'));
    expect(() => buildKong(loadDeclarations(files))).toThrow(DuplicateRouteError);
    // The whole generator refuses too, so no half-written kong.yaml or compose file comes out.
    const tenantsYaml = readFileSync(join(here, '../../../deploy/tenants.yaml'), 'utf8');
    expect(() => generate({ tenantsYaml, declarations: files })).toThrow(DuplicateRouteError);
  });

  it('the same template under different methods, or a different literal segment, is not a duplicate', () => {
    expect(() => buildKong(loadDeclarations(pair(route('/v1/examples/{id}', 'GET'), route('/v1/examples/{key}', 'DELETE'))))).not.toThrow();
    expect(() => buildKong(loadDeclarations(pair(route('/v1/examples/{id}'), route('/v1/examples/{id}/parts'))))).not.toThrow();
  });
});
