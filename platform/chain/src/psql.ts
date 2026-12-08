import { compose, TARGET } from './target.ts';

/**
 * Runs SQL as a database role through psql inside the postgres container. Returns stdout, one value per line with no
 * headers. Throws on any SQL error. The stand-in's local socket trusts every role. Phase 1's pg_hba trusts none on the
 * socket (plan 04-29), so on the host psql signs in as the superuser over TCP, as hostdb.ts does, and takes the role
 * with SET ROLE, which checks privileges and row-level security as that role.
 */
export function psql(role: string, db: string, sql: string): string {
  const r =
    TARGET === 'ci'
      ? compose(['exec', '-T', 'postgres', 'psql', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-U', role, '-d', db], sql)
      : compose(
          [
            'exec', '-T', 'postgres', 'sh', '-c',
            'PGPASSWORD=$(cat "$0") exec psql -X -q -t -A -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$1" -d "$2"',
            process.env.PG_SUPERUSER_SECRET ?? '/run/secrets/postgres_password', process.env.PG_SUPERUSER ?? 'postgres', db,
          ],
          role === (process.env.PG_SUPERUSER ?? 'postgres') ? sql : `set role "${role}";\n${sql}`,
        );
  if (r.status !== 0) throw new Error(`psql as ${role} failed (${r.status}): ${r.stderr}`);
  return r.stdout;
}
