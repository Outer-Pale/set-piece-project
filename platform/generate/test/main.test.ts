import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, run } from '../main.ts';
import { loadTenants, TenantsError } from '../tenants.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
const goodYaml = readFileSync(join(repoRoot, 'deploy/tenants.yaml'), 'utf8');
const A = '6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90';
const B = '0a7c9d34-1b2e-4f60-8a91-3c5d7e9f1b23';

function scratchRoot(): string {
  mkdirSync(join(repoRoot, '.work'), { recursive: true });
  const root = mkdtempSync(join(repoRoot, '.work/gen-'));
  mkdirSync(join(root, 'deploy'), { recursive: true });
  cpSync(join(repoRoot, 'deploy/tenants.yaml'), join(root, 'deploy/tenants.yaml'));
  cpSync(join(import.meta.dirname, 'fixtures/compose.base.fixture.yaml'), join(root, 'compose.base.yaml'));
  return root;
}

describe('tenants.yaml validation', () => {
  const bad: [string, string, string][] = [
    ['nil UUID', `tenants:\n  - {alias: a, id: 00000000-0000-0000-0000-000000000000, name: A}\n`, 'nil UUID'],
    ['duplicate alias', `tenants:\n  - {alias: a, id: ${A}, name: A}\n  - {alias: a, id: ${B}, name: B}\n`, 'duplicate alias'],
    ['duplicate id', `tenants:\n  - {alias: a, id: ${A}, name: A}\n  - {alias: b, id: ${A}, name: B}\n`, 'duplicate id'],
    ['bad alias', `tenants:\n  - {alias: "Has Space", id: ${A}, name: A}\n`, '/tenants/0/alias'],
    ['missing id', `tenants:\n  - {alias: a, name: A}\n`, 'id'],
    ['empty list', `tenants: []\n`, '/tenants'],
  ];
  it.each(bad)('refuses %s', (_n, yaml, needle) => {
    expect(() => loadTenants(yaml)).toThrow(TenantsError);
    try {
      loadTenants(yaml);
    } catch (e) {
      expect((e as TenantsError).message).toContain(needle);
    }
  });

  it('reports every error at once', () => {
    const yaml = `tenants:\n  - {alias: "Bad Alias", id: 00000000-0000-0000-0000-000000000000, name: A}\n`;
    try {
      loadTenants(yaml);
      expect.unreachable();
    } catch (e) {
      expect((e as TenantsError).errors.length).toBeGreaterThanOrEqual(1);
    }
    const two = `tenants:\n  - {alias: a, id: ${A}, name: A}\n  - {alias: a, id: ${A}, name: B}\n`;
    expect((() => { try { loadTenants(two); } catch (e) { return (e as TenantsError).errors; } })()).toHaveLength(2);
  });
});

describe('realm output', () => {
  const realm = JSON.parse(generate({ tenantsYaml: goodYaml }).get('keycloak/realm.json')!);
  it('enables organizations with one per tenant carrying tenant_id', () => {
    expect(realm.organizationsEnabled).toBe(true);
    expect(realm.organizations[0].attributes.tenant_id).toEqual([A]);
  });
  it('sets the five settings and RS256', () => {
    const edge = realm.clients.find((c: any) => c.clientId === 'setpiece-edge');
    expect(edge.attributes['access.token.header.type.rfc9068']).toBe('true');
    expect(edge.attributes['access.token.signed.response.alg']).toBe('RS256');
    expect(edge.defaultClientScopes).toContain('organization');
    const scopes = Object.fromEntries(realm.clientScopes.map((s: any) => [s.name, s]));
    const org = scopes.organization.protocolMappers[0];
    expect(org.protocolMapper).toBe('oidc-organization-membership-mapper');
    expect(org.config.addOrganizationAttributes).toBe('true');
    const edgeMappers = scopes['setpiece-edge-claims'].protocolMappers;
    expect(edgeMappers.find((m: any) => m.protocolMapper === 'oidc-audience-mapper').config['included.client.audience']).toBe('setpiece-edge');
    expect(realm.clients[0].protocolMappers.some((m: any) => m.config['claim.name'] === 'client_id')).toBe(true);
    expect(realm.defaultSignatureAlgorithm).toBe('RS256');
  });
});

describe('write and --check', () => {
  it('is idempotent and --check catches missing and changed files', () => {
    const root = scratchRoot();
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    expect(run(root, ['--check'], log)).toBe(1);
    expect(lines.join('\n')).toContain('keycloak/realm.json (missing)');
    expect(run(root, [], log)).toBe(0);
    const first = readFileSync(join(root, 'keycloak/realm.json'), 'utf8');
    expect(run(root, [], log)).toBe(0);
    expect(readFileSync(join(root, 'keycloak/realm.json'), 'utf8')).toBe(first);
    expect(run(root, ['--check'], log)).toBe(0);
    writeFileSync(join(root, 'keycloak/realm.json'), `${first} `);
    lines.length = 0;
    expect(run(root, ['--check'], log)).toBe(1);
    expect(lines.join('\n')).toContain('keycloak/realm.json (differs)');
  });

  it('changing tenants.yaml without regenerating fails --check', () => {
    const root = scratchRoot();
    run(root, [], () => {});
    writeFileSync(join(root, 'deploy/tenants.yaml'), goodYaml.replace('Development', 'Renamed'));
    expect(run(root, ['--check'], () => {})).toBe(1);
  });

  it('the committed realm is current', () => {
    expect(run(repoRoot, ['--check'], () => {})).toBe(0);
  });
});
