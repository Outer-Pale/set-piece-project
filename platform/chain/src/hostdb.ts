import { compose } from './target.ts';

const env = (name: string, fallback: string): string => process.env[name] ?? fallback;

/** sample's and sample-sink's databases; settable because Phase 1's naming is reconciled in plan 04-29. */
export const SAMPLE_DB = env('CHAIN_SAMPLE_DB', 'sample');
export const SINK_DB = env('CHAIN_SINK_DB', 'sample_sink');

/**
 * Runs SQL as the Postgres superuser over TCP inside the postgres container, the way scripts/data-check does: the password
 * goes from the secret file into PGPASSWORD there and never out here. A superuser sees every tenant's rows (row-level security
 * does not apply to it), which is what these checks need. Returns stdout, one value per line. Throws on any SQL error.
 */
export function sql(db: string, text: string): string {
  const su = env('PG_SUPERUSER', 'postgres');
  const secret = env('PG_SUPERUSER_SECRET', '/run/secrets/postgres_password');
  const r = compose(
    ['exec', '-T', 'postgres', 'sh', '-c', 'PGPASSWORD=$(cat "$0") exec psql -X -q -t -A -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$1" -d "$2"', secret, su, db],
    text,
  );
  if (r.status !== 0) throw new Error(`psql on ${db} failed (${r.status}): ${r.stderr.trim()}`);
  return r.stdout.trim();
}

/** A query that returns one number. */
export function count(db: string, query: string): number {
  return Number(sql(db, `${query};`).split('\n')[0]);
}

/** The database's clock, so "since the test began" does not depend on this machine's clock. */
export function dbNow(): string {
  return sql(SAMPLE_DB, 'select now();');
}

/** Single-quote a value for SQL. Values here are run ids and uuids; this is not a general escape for user input. */
export const q = (v: string): string => `'${v.replaceAll("'", "''")}'`;
