import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, readMaxConnections } from '../main.ts';
import { loadDeclarations, type Declarations } from '../inputs.ts';
import { buildHba, buildInitSql, checkPoolSum, PoolSumError } from '../pg.ts';
import { POSTGRES_RESERVED } from '../platform-services.ts';

const here = import.meta.dirname;
const fixture = (n: string) => ({ path: `${n}.json`, text: readFileSync(join(here, `fixtures/pg/${n}.json`), 'utf8') });
const load = (...names: string[]) => loadDeclarations(names.map(fixture));
const golden = (n: string, out: string) => {
  const path = join(here, `golden/${n}`);
  if (process.env.UPDATE_GOLDEN) writeFileSync(path, out);
  return readFileSync(path, 'utf8');
};
const reserved = Object.values(POSTGRES_RESERVED).reduce((a, b) => a + b, 0);
const withPool = (poolMax: number): Declarations[] => {
  const [d] = load('sample');
  return [{ ...d!, database: { poolMax } }];
};

describe('tracer: a service with a database declaration', () => {
  const decls = load('sample');
  it('has a block naming its three roles and three hba lines', () => {
    const sql = buildInitSql(decls);
    for (const r of ['sample_owner', 'sample_app', 'sample_cdc']) expect(sql).toContain(r);
    expect(buildHba(decls).split('\n').filter((l) => l.startsWith('host '))).toEqual([
      'host sample sample_owner samenet scram-sha-256',
      'host sample sample_app samenet scram-sha-256',
      'host sample sample_cdc samenet scram-sha-256',
    ]);
  });
});

describe('golden files', () => {
  const decls = load('edge-auth', 'sample', 'sample-peer');
  it('init.sql matches', () => expect(buildInitSql(decls)).toBe(golden('init.sql', buildInitSql(decls))));
  it('services.conf matches', () => expect(buildHba(decls)).toBe(golden('services.conf', buildHba(decls))));
  it('edge-auth, with no database, appears in neither', () => {
    expect(buildInitSql(decls)).not.toContain('edge_auth');
    expect(buildHba(decls)).not.toContain('edge_auth');
  });
});

describe('names (PG-2)', () => {
  const sql = buildInitSql(load('sample-peer'));
  it('sample-peer gives sample_peer, _owner, _app and _cdc', () => {
    for (const r of ['sample_peer', 'sample_peer_owner', 'sample_peer_app', 'sample_peer_cdc']) expect(sql).toContain(r);
    expect(sql).not.toContain('sample-peer_');
  });
  it('every role and database name reaches a statement through %I, never a bare identifier', () => {
    const statements = sql.split('\n').filter((l) => /^(create|alter|grant|revoke)\b/.test(l.trim()) && !l.includes('format('));
    expect(statements).toEqual(['revoke all on schema public from public;']);
  });
});

describe('pg_hba allowlist (PG-5)', () => {
  const hba = buildHba(load('sample', 'sample-peer'));
  it('has no replication or all database line', () => {
    expect(hba.split('\n').filter((l) => /^host +(replication|all) /.test(l))).toEqual([]);
  });
  it('a _cdc role connects only to its own database', () => {
    const cdc = hba.split('\n').filter((l) => l.includes('_cdc'));
    expect(cdc).toEqual([
      'host sample sample_cdc samenet scram-sha-256',
      'host sample_peer sample_peer_cdc samenet scram-sha-256',
    ]);
  });
});

describe('no password in the SQL (T-03-27)', () => {
  it('the only password source is a .scram file variable', () => {
    const sql = buildInitSql(load('sample', 'sample-peer'));
    const pw = sql.split('\n').filter((l) => /password/i.test(l) && !l.startsWith('--'));
    expect(pw.length).toBe(6);
    for (const l of pw) expect(l).toMatch(/:'(owner|app|cdc)_scram'/);
    expect(sql).not.toMatch(/SCRAM-SHA-256\$|password '/);
  });
});

describe('pool sum (D-13)', () => {
  // Each database service holds its pool plus one readiness connection (chassis 0.5.1, M3).
  const room = 100 - reserved - 1;
  it('passes one below the free room', () => expect(() => checkPoolSum(withPool(room - 1), 100)).not.toThrow());
  it('fails at the free room, naming sum, reservation and max_connections', () => {
    expect(() => checkPoolSum(withPool(room), 100)).toThrowError(PoolSumError);
    expect(() => checkPoolSum(withPool(room), 100)).toThrowError(
      new RegExp(`${room + 1}.*sample=${room}\\+1.*${reserved}.*max_connections \\(100\\)`),
    );
  });
  it('is checked by generate()', () => {
    const base = { tenantsYaml: readFileSync(join(here, '../../../deploy/tenants.yaml'), 'utf8') };
    const text = JSON.stringify({ ...JSON.parse(fixture('sample').text), database: { poolMax: 100 } });
    expect(() => generate({ ...base, declarations: [{ path: 'sample.json', text }] })).toThrowError(PoolSumError);
    expect(generate({ ...base, declarations: [fixture('sample')] }).has('pg/hba.d/services.conf')).toBe(true);
  });
});

describe('max_connections', () => {
  it('is read from the postgres command in compose.base.yaml', () => {
    const root = mkdtempSync(join(tmpdir(), 'pg-'));
    writeFileSync(join(root, 'compose.base.yaml'), readFileSync(join(here, 'fixtures/compose.base.maxconn.yaml')));
    expect(readMaxConnections(root)).toBe(150);
  });
  it('is undefined (so 100) with no argument or no file', () => {
    const root = mkdtempSync(join(tmpdir(), 'pg-'));
    expect(readMaxConnections(root)).toBeUndefined();
    writeFileSync(join(root, 'compose.base.yaml'), 'services:\n  postgres:\n    image: x\n');
    expect(readMaxConnections(root)).toBeUndefined();
  });
});
