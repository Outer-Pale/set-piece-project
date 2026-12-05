import { compose } from './target.ts';

/**
 * Runs SQL as a database role through psql inside the postgres container (the local socket, which the
 * image trusts). Returns stdout, one value per line with no headers. Throws on any SQL error.
 */
export function psql(role: string, db: string, sql: string): string {
  const r = compose(['exec', '-T', 'postgres', 'psql', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-U', role, '-d', db], sql);
  if (r.status !== 0) throw new Error(`psql as ${role} failed (${r.status}): ${r.stderr}`);
  return r.stdout;
}
