// PG-1 to PG-5 on a real Postgres 18 (plan 03-10; CONTEXT D-11, D-12). Needs a container
// runtime. There is no skip: with no runtime, beforeAll throws and every case fails (C0010 10.8).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDeclarations } from '../inputs.ts';
import { buildHba, buildInitSql } from '../pg.ts';

const here = import.meta.dirname;
const repo = join(here, '../../..');
const fixtures = join(here, 'fixtures/pg');
const SERVICES = ['sample', 'sample-peer'];
const ROLES = ['owner', 'app', 'cdc'];
const allRoles = ['sample', 'sample_peer'].flatMap((db) => ROLES.map((r) => `${db}_${r}`));

const scratch = mkdtempSync(join(tmpdir(), 'pg-init-'));
const secretsDir = join(scratch, 'secrets');
const started: StartedTestContainer[] = [];
const logs = new Map<StartedTestContainer, { text: string }>();

// The same two builders generate() calls; generate() itself also rejects the two fixtures'
// shared route, which has nothing to do with Postgres.
const generated = (names: string[]) => {
  const decls = loadDeclarations(names.map((n) => ({ path: `${n}.json`, text: readFileSync(join(fixtures, `${n}.json`), 'utf8') })));
  return new Map([['pg/init.sql', buildInitSql(decls)], ['pg/hba.d/services.conf', buildHba(decls)]]);
};
const password = (role: string) => readFileSync(join(secretsDir, role), 'utf8');

async function startPostgres(names: string[], scramRoles: string[]): Promise<StartedTestContainer> {
  const files = generated(names);
  const copy = (content: string | Buffer, target: string) => ({ content, target, mode: 0o644 });
  const log = { text: '' };
  const c = await new GenericContainer('postgres:18')
    .withEnvironment({ POSTGRES_PASSWORD: 'superuser-test-only' })
    .withCommand(['postgres', '-c', 'hba_file=/etc/pg/pg_hba.conf', '-c', 'log_statement=all'])
    .withExposedPorts(5432)
    .withCopyContentToContainer([
      copy(readFileSync(join(fixtures, 'base/pg_hba.conf')), '/etc/pg/pg_hba.conf'),
      copy(files.get('pg/hba.d/services.conf')!, '/etc/pg/hba.d/services.conf'),
      copy(files.get('pg/init.sql')!, '/pg/init.sql'),
      ...scramRoles.map((r) => copy(readFileSync(join(secretsDir, `${r}.scram`)), `/run/secrets/pg-init/${r}.scram`)),
    ])
    .withLogConsumer((stream) => stream.on('data', (l) => (log.text += l.toString())))
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
    .start()
    .catch((e: Error) => {
      throw new Error(`${e.message}\n--- container log ---\n${log.text}`);
    });
  started.push(c);
  logs.set(c, log);
  return c;
}

/** psql inside the container over TCP (so pg_hba applies); local socket as postgres when no user. */
async function psql(c: StartedTestContainer, db: string, sql: string, as?: string) {
  const args = as
    ? ['psql', '-h', '127.0.0.1', '-U', as, '-d', db, '-v', 'ON_ERROR_STOP=1', '-tA', '-c', sql]
    : ['psql', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-tA', '-c', sql];
  const r = await c.exec(args, as ? { env: { PGPASSWORD: password(as) } } : undefined);
  return { code: r.exitCode, out: r.stdout.trim(), err: r.stderr };
}
const runInit = (c: StartedTestContainer) =>
  c.exec(['psql', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres', '-f', '/pg/init.sql']);

async function snapshot(c: StartedTestContainer): Promise<string[]> {
  const parts = [
    await psql(c, 'postgres', "select rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls from pg_roles where rolname like 'sample%' order by 1"),
    await psql(c, 'postgres', "select datname, pg_get_userbyid(datdba), datacl from pg_database where datname like 'sample%' order by 1"),
  ];
  for (const db of ['sample', 'sample_peer']) {
    parts.push(await psql(c, db, "select grantee, table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public' order by 1, 2, 3"));
    parts.push(await psql(c, db, 'select defaclrole::regrole, defaclnamespace::regnamespace, defaclobjtype, defaclacl from pg_default_acl order by 1, 3'));
  }
  return parts.map((p) => p.out);
}

// The log consumer collects the stream as it arrives (c.logs() never ends while the container runs).
const logText = (c: StartedTestContainer): string => logs.get(c)!.text;

let main: StartedTestContainer;

beforeAll(async () => {
  mkdirSync(secretsDir);
  const root = join(scratch, 'root');
  for (const s of SERVICES) {
    mkdirSync(join(root, 'contracts', s), { recursive: true });
    cpSync(join(fixtures, `${s}.json`), join(root, 'contracts', s, 'declarations.json'));
  }
  const r = spawnSync('node', [join(repo, 'scripts/db-secrets.mjs'), '--secrets', secretsDir, '--root', root], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`db-secrets failed: ${r.stderr}`);
  expect(readdirSync(secretsDir)).toHaveLength(allRoles.length * 2);
  main = await startPostgres(SERVICES, allRoles);
});

afterAll(async () => {
  await Promise.all(started.map((c) => c.stop()));
  rmSync(scratch, { recursive: true, force: true });
});

describe('tracer', () => {
  it('the generated init.sql runs and sample_app connects to sample with its password', async () => {
    const run = await runInit(main);
    expect(run.exitCode, run.output).toBe(0);
    const client = new pg.Client({ host: main.getHost(), port: main.getMappedPort(5432), user: 'sample_app', password: password('sample_app'), database: 'sample' });
    await client.connect();
    try {
      expect((await client.query('select current_user')).rows[0].current_user).toBe('sample_app');
    } finally {
      await client.end();
    }
  });
});

describe('PG-1 idempotent', () => {
  it('a second run exits 0 and leaves roles, databases, grants and default ACLs identical', async () => {
    const before = await snapshot(main);
    expect(before[0]).toContain('sample_peer_cdc');
    const run2 = await runInit(main);
    expect(run2.exitCode, run2.output).toBe(0);
    expect(await snapshot(main)).toEqual(before);
  });
});

describe('PG-3 SCRAM only', () => {
  it('every service role stores a SCRAM-SHA-256 verifier', async () => {
    const r = await psql(main, 'postgres', "select rolname from pg_authid where rolname like 'sample%' and rolpassword like 'SCRAM-SHA-256$%' order by 1");
    expect(r.out.split('\n')).toEqual([...allRoles].sort());
  });
  it('no password file content appears in the server log with log_statement = all', async () => {
    const log = logText(main);
    expect(log).toContain('alter role'); // statements are being logged, so the grep below means something
    for (const role of allRoles) expect(log, role).not.toContain(password(role));
  });
});

describe('PG-4 fenced roles', () => {
  it('sample_app cannot create a table, owns nothing, and has neither BYPASSRLS nor superuser', async () => {
    const create = await psql(main, 'sample', 'create table t (i int)', 'sample_app');
    expect(create.code).not.toBe(0);
    expect(create.err).toMatch(/permission denied/);
    expect((await psql(main, 'sample', "select count(*) from pg_class where relowner = 'sample_app'::regrole", 'sample_app')).out).toBe('0');
    expect((await psql(main, 'sample', "select rolbypassrls, rolsuper from pg_roles where rolname = 'sample_app'", 'sample_app')).out).toBe('f|f');
  });
  it('sample_app cannot connect to sample_peer', async () => {
    const r = await psql(main, 'sample_peer', 'select 1', 'sample_app');
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/no pg_hba\.conf entry/);
  });
  it('PUBLIC has no connect on either database and no create on schema public', async () => {
    for (const db of ['sample', 'sample_peer']) {
      expect((await psql(main, 'postgres', `select has_database_privilege('public', '${db}', 'connect')`)).out, db).toBe('f');
      expect((await psql(main, db, "select has_schema_privilege('public', 'public', 'create')")).out, db).toBe('f');
    }
  });
  it('a table made by sample_owner is usable by sample_app through default privileges', async () => {
    const made = await psql(main, 'sample', 'create table items (id int primary key, v text)', 'sample_owner');
    expect(made.code, made.err).toBe(0);
    for (const stmt of ["insert into items values (1, 'a')", "update items set v = 'b'", 'select v from items', 'delete from items']) {
      const r = await psql(main, 'sample', stmt, 'sample_app');
      expect(r.code, `${stmt}: ${r.err}`).toBe(0);
    }
    expect((await psql(main, 'sample', 'drop table items', 'sample_app')).code).not.toBe(0);
  });
});

describe('PG-5 a live new service', () => {
  it('sample-peer added to a running container connects without a restart, and no role gets replication of another database', async () => {
    const c = await startPostgres(['sample'], ['sample_owner', 'sample_app', 'sample_cdc']);
    expect((await runInit(c)).exitCode).toBe(0);
    expect((await psql(c, 'sample_peer', 'select 1', 'sample_peer_app')).code).not.toBe(0);
    const startTime = (await psql(c, 'postgres', 'select pg_postmaster_start_time()')).out;

    const files = generated(SERVICES);
    await c.copyContentToContainer([
      { content: files.get('pg/hba.d/services.conf')!, target: '/etc/pg/hba.d/services.conf', mode: 0o644 },
      { content: files.get('pg/init.sql')!, target: '/pg/init.sql', mode: 0o644 },
      ...['owner', 'app', 'cdc'].map((r) => ({ content: readFileSync(join(secretsDir, `sample_peer_${r}.scram`)), target: `/run/secrets/pg-init/sample_peer_${r}.scram`, mode: 0o644 })),
    ]);
    const run = await runInit(c);
    expect(run.exitCode, run.output).toBe(0);

    const r = await psql(c, 'sample_peer', 'select current_user', 'sample_peer_app');
    expect(r.out, r.err).toBe('sample_peer_app');
    expect((await psql(c, 'postgres', 'select pg_postmaster_start_time()')).out).toBe(startTime);
    expect((await psql(c, 'sample', 'select 1', 'sample_peer_app')).code).not.toBe(0);
    expect((await psql(c, 'sample_peer', 'select 1', 'sample_cdc')).code).not.toBe(0);
    expect((await psql(c, 'postgres', "select count(*) from pg_hba_file_rules where 'replication' = any(database)")).out).toBe('0');
  });
});
