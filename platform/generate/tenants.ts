import Type from 'typebox';
import Value from 'typebox/value';
import { parse } from 'yaml';

export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export const TenantSchema = Type.Object(
  {
    alias: Type.String({ pattern: '^[a-z0-9][a-z0-9-]*$' }),
    id: Type.String({ format: 'uuid' }),
    name: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export const TenantsSchema = Type.Object(
  { tenants: Type.Array(TenantSchema, { minItems: 1 }) },
  { additionalProperties: false },
);

export type Tenant = { alias: string; id: string; name: string };
export type Tenants = { tenants: Tenant[] };

export class TenantsError extends Error {
  readonly errors: string[];
  constructor(errors: string[]) {
    super(`deploy/tenants.yaml is invalid:\n- ${errors.join('\n- ')}`);
    this.name = 'TenantsError';
    this.errors = errors;
  }
}

/** Parses and validates the tenant list. Reports every error at once. */
export function loadTenants(yamlText: string): Tenants {
  let doc: unknown;
  try {
    doc = parse(yamlText);
  } catch (e) {
    throw new TenantsError([`not valid YAML: ${(e as Error).message}`]);
  }
  const errors: string[] = [];
  for (const err of Value.Errors(TenantsSchema, doc)) {
    errors.push(`${err.instancePath || '/'}: ${err.message}`);
  }
  if (errors.length === 0) {
    const { tenants } = doc as Tenants;
    const aliases = new Set<string>();
    const ids = new Set<string>();
    tenants.forEach((t, i) => {
      if (t.id === NIL_UUID) errors.push(`/tenants/${i}/id: the nil UUID is reserved for the platform tenant`);
      if (aliases.has(t.alias)) errors.push(`/tenants/${i}/alias: duplicate alias "${t.alias}"`);
      if (ids.has(t.id)) errors.push(`/tenants/${i}/id: duplicate id "${t.id}"`);
      aliases.add(t.alias);
      ids.add(t.id);
    });
  }
  if (errors.length > 0) throw new TenantsError(errors);
  return doc as Tenants;
}
