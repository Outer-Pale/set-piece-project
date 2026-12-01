import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildCompose } from '../compose.ts';
import { loadDeclarations } from '../inputs.ts';

const here = import.meta.dirname;
const fixture = (n: string) => ({ path: `${n}.json`, text: readFileSync(join(here, `fixtures/compose-db/${n}.json`), 'utf8') });
const load = (...names: string[]) => loadDeclarations(names.map(fixture));
const files: Record<string, string> = {
  'deploy/tenants.yaml': 'tenants: []\n',
  'edge-auth/clients.json': '{"routes":{}}\n',
  'kong/kong.yaml': '_format_version: "3.0"\n',
  'pg/init.sql': 'select 1;\n',
};
const read = (over: Record<string, string> = {}) => (p: string) => ({ ...files, ...over })[p]!;
const build = (names: string[], over: Record<string, string> = {}) => parse(buildCompose(load(...names), read(over)));

describe('tracer: a database service gets its migrate container and waits for it (CP-1, D-09, D-12)', () => {
  const doc = build(['sample']);
  it('makes sample depend on sample-migrate completing successfully', () => {
    expect(doc.services.sample.depends_on['sample-migrate'].condition).toBe('service_completed_successfully');
  });
  it('gives sample-migrate only the owner secret, at the one db-password path', () => {
    expect(doc.services['sample-migrate'].secrets).toEqual([
      { source: 'sample_owner', target: '/run/secrets/chassis/db-password' },
    ]);
  });
});
