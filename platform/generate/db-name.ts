/** A service's database and role prefix: every `-` becomes `_` (E06 spec PG-2). */
export function dbName(service: string): string {
  return service.replaceAll('-', '_');
}
