import { compose, TARGET } from './target.ts';

const SU = () => process.env.PG_SUPERUSER ?? 'postgres';
const SU_SECRET = () => process.env.PG_SUPERUSER_SECRET ?? '/run/secrets/postgres_password';
const FLAGS = ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'];

/**
 * Compose arguments for psql as a database role inside the postgres container, and the SQL to send it. The stand-in's local
 * socket trusts every role. Phase 1's pg_hba trusts none on the socket (plan 04-29), so on the host psql signs in as the
 * superuser over TCP, as hostdb.ts does, and takes the role with SET ROLE, which checks privileges and row-level security as
 * that role. `extra` goes to psql before the connection options.
 */
export function psqlExec(role: string, db: string, sql: string, extra: string[] = []): { args: string[]; sql: string } {
  if (TARGET === 'ci') return { args: ['exec', '-T', 'postgres', 'psql', ...FLAGS, ...extra, '-U', role, '-d', db], sql };
  return {
    args: [
      'exec', '-T', 'postgres', 'sh', '-c',
      'PGPASSWORD=$(cat "$0") exec psql "$@"',
      SU_SECRET(), ...FLAGS, ...extra, '-h', '127.0.0.1', '-U', SU(), '-d', db,
    ],
    sql: role === SU() ? sql : `set role "${role}";\n${sql}`,
  };
}

/** Runs SQL as a database role (see psqlExec). Returns stdout, one value per line with no headers. Throws on any SQL error. */
export function psql(role: string, db: string, sql: string): string {
  const p = psqlExec(role, db, sql);
  const r = compose(p.args, p.sql);
  if (r.status !== 0) throw new Error(`psql as ${role} failed (${r.status}): ${r.stderr}`);
  return r.stdout;
}
