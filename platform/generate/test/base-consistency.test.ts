import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { readInputs } from '../main.ts';
import { PG_SUPERUSER_SECRET, POSTGRES_IMAGE, POSTGRES_RESERVED } from '../platform-services.ts';

// Plan 03-13 (D-13): the connection caps and the Postgres names in compose.base.yaml equal the generator's.
const root = join(import.meta.dirname, '../../..');
type Service = { image?: string; command?: string[]; environment?: Record<string, string> };
const base = parse(readFileSync(join(root, 'compose.base.yaml'), 'utf8')) as {
  services: Record<string, Service>;
  secrets: Record<string, unknown>;
};

describe('compose.base.yaml agrees with the generator', () => {
  it('sets max_connections, and the pool-sum check reads that value', () => {
    const words = base.services.postgres!.command!;
    const set = words.find((w) => w.startsWith('max_connections='));
    expect(set).toBeDefined();
    expect(readInputs(root).maxConnections).toBe(Number(set!.split('=')[1]));
  });

  it("caps Keycloak's and OpenFGA's pools at their reservation", () => {
    expect(Number(base.services.keycloak!.environment!.KC_DB_POOL_MAX_SIZE)).toBe(POSTGRES_RESERVED.keycloak);
    expect(Number(base.services.openfga!.environment!.OPENFGA_DATASTORE_MAX_OPEN_CONNS)).toBe(POSTGRES_RESERVED.openfga);
  });

  it('uses the same Postgres image and superuser secret', () => {
    expect(base.services.postgres!.image!.split(' ')[0]).toBe(POSTGRES_IMAGE);
    expect(Object.keys(base.secrets)).toContain(PG_SUPERUSER_SECRET);
  });
});
