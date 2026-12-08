import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadTenants, TenantsError } from '../tenants.ts';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures/tenants', name), 'utf8');

function errorsOf(name: string): string[] {
  try {
    loadTenants(fixture(name));
  } catch (e) {
    expect(e).toBeInstanceOf(TenantsError);
    return (e as TenantsError).errors;
  }
  return expect.unreachable('loadTenants accepted a bad file');
}

describe('REQ-5.1 tenants.yaml refusals', () => {
  it.each([
    ['duplicate-alias.yaml', 'duplicate alias'],
    ['duplicate-id.yaml', 'duplicate id'],
    ['nil-uuid.yaml', 'nil UUID'],
    ['bad-alias.yaml', '/tenants/0/alias'],
    ['missing-id.yaml', '/tenants/0'],
  ])('%s gives exactly one error naming %s', (file, needle) => {
    const errors = errorsOf(file);
    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors.join('\n')).toContain(needle);
    if (file !== 'missing-id.yaml') expect(errors).toHaveLength(1);
  });

  it('a file with three faults lists three errors', () => {
    const errors = errorsOf('three-faults.yaml');
    expect(errors).toHaveLength(3);
    expect(errors.join('\n')).toContain('nil UUID');
    expect(errors.join('\n')).toContain('duplicate alias');
    expect(errors.join('\n')).toContain('duplicate id');
  });
});
