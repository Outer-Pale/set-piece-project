import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RESET_ANSWER_AFTER_S } from '../kong.ts';
import { generate } from '../main.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
const files = generate({ tenantsYaml: readFileSync(join(repoRoot, 'deploy/tenants.yaml'), 'utf8') });
const realm = JSON.parse(files.get('keycloak/realm.json')!);
const testRealm = JSON.parse(files.get('keycloak/realm.test.json')!);

/** Every path in `base` exists in `sup` with the same value; arrays may only grow at the end. */
function missingPaths(base: unknown, sup: unknown, path = '$'): string[] {
  if (Array.isArray(base)) {
    if (!Array.isArray(sup) || sup.length < base.length) return [`${path} (array shorter or missing)`];
    return base.flatMap((v, i) => missingPaths(v, sup[i], `${path}[${i}]`));
  }
  if (base !== null && typeof base === 'object') {
    if (sup === null || typeof sup !== 'object' || Array.isArray(sup)) return [`${path} (not an object)`];
    return Object.entries(base).flatMap(([k, v]) => missingPaths(v, (sup as any)[k], `${path}.${k}`));
  }
  return base === sup ? [] : [`${path} (${JSON.stringify(base)} vs ${JSON.stringify(sup)})`];
}

const scopes = (r: any) => Object.fromEntries(r.clientScopes.map((s: any) => [s.name, s]));

describe('REQ-5.2 realm.json', () => {
  it.each([
    ['audience mapper', (r: any) => scopes(r)['setpiece-edge-claims'].protocolMappers.find((m: any) => m.protocolMapper === 'oidc-audience-mapper').config['included.client.audience'], 'setpiece-edge'],
    ['organization default scope on the edge client', (r: any) => r.clients[0].defaultClientScopes.includes('organization'), true],
    ['organization attributes', (r: any) => scopes(r).organization.protocolMappers[0].config.addOrganizationAttributes, 'true'],
    ['at+jwt header type', (r: any) => r.clients[0].attributes['access.token.header.type.rfc9068'], 'true'],
    ['client_id claim', (r: any) => r.clients[0].protocolMappers.find((m: any) => m.config['claim.name'] === 'client_id').config['claim.value'], 'setpiece-edge'],
    ['a browser redirect URI on the deployment\'s own origin (OP-409)', (r: any) => [r.clients[0].redirectUris, r.clients[0].webOrigins], [['$(env:PUBLIC_URL)/*'], ['$(env:PUBLIC_URL)']]],
  ])('has %s', (_n, pick, expected) => {
    expect(pick(realm)).toEqual(expected);
  });

  it('has no people and only the edge, alpha and people-service clients, with Keycloak\'s admin-cli kept off the password grant', () => {
    expect(realm.users.map((u: any) => u.username)).toEqual(['service-account-setpiece-people']);
    // OP-463: the alpha's client is in the deployed realm too, so a deployed platform can sign people in to it.
    expect(realm.clients.map((c: any) => c.clientId)).toEqual(['setpiece-edge', 'admin-cli', 'setpiece-alpha-web', 'setpiece-people']);
    expect(realm.clients[1]).toEqual({ clientId: 'admin-cli', publicClient: true, directAccessGrantsEnabled: false });
  });

  it('gives the people service a login that can only read, with no sign-in flow and no edge audience (plan 2.2)', () => {
    const people = realm.clients.find((c: any) => c.clientId === 'setpiece-people');
    expect(people).toMatchObject({
      publicClient: false,
      secret: '$(file:UTF-8:/run/secrets/keycloak-people-secret)',
      standardFlowEnabled: false,
      directAccessGrantsEnabled: false,
      serviceAccountsEnabled: true,
      defaultClientScopes: ['basic', 'kc-admin-api'],
    });
    expect(realm.users[0]).toEqual({
      username: 'service-account-setpiece-people',
      enabled: true,
      serviceAccountClientId: 'setpiece-people',
      clientRoles: { 'realm-management': ['view-organizations', 'view-users', 'manage-organizations', 'manage-users'] },
    });
  });

  it('locks out repeated wrong passwords and refuses short ones (skeleton review M2)', () => {
    expect(realm.bruteForceProtected).toBe(true);
    expect(realm.passwordPolicy).toBe('length(12) and notUsername');
  });

  it("links Keycloak's error pages back to the app (plan 1.10)", () => {
    expect(realm.clients.find((c: any) => c.clientId === 'setpiece-alpha-web').baseUrl).toBe('$(env:ALPHA_WEB_ORIGIN)/');
  });

  it("replaces Keycloak's own flows, whose password reset lets the emailed link set up a new app (plan 3.6)", () => {
    expect([realm.browserFlow, realm.resetCredentialsFlow]).toEqual(['setpiece browser', 'setpiece reset credentials']);
    const flows = Object.fromEntries(realm.authenticationFlows.map((f: any) => [f.alias, f.authenticationExecutions]));
    const inFull = (alias: string): string[] => flows[alias].flatMap((e: any) => (e.authenticatorFlow ? inFull(e.flowAlias) : [e.authenticator]));
    expect(inFull(realm.resetCredentialsFlow)).toEqual(['reset-credentials-choose-user', 'reset-credential-email', 'conditional-user-configured', 'auth-otp-form', 'reset-password']);
    const configs = realm.authenticatorConfig.map((c: any) => c.alias);
    for (const e of Object.values(flows).flat() as any[]) if (e.authenticatorConfig) expect(configs).toContain(e.authenticatorConfig);
  });

  it('gives someone half an hour to set up an app', () => {
    expect(realm.accessCodeLifespanUserAction).toBe(1800);
  });

  it('counts the code for as long as a session can last, and the password not at all', () => {
    expect(realm.ssoSessionMaxLifespan).toBeUndefined(); // Keycloak's default, 10 hours
    const config = Object.fromEntries(realm.authenticatorConfig.map((c: any) => [c.alias, c.config]));
    expect(config['setpiece level 1']['loa-max-age']).toBe('0');
    expect(config['setpiece level 2']['loa-max-age']).toBe('36000');
    for (const code of ['setpiece code asked for', 'setpiece code', 'setpiece reset code']) expect(config[code]['default.reference.maxAge']).toBe('36000');
  });

  it('sends a person who accepts an invite to the app, already signed in (plan 3.3)', () => {
    for (const o of realm.organizations) expect(o.redirectUrl).toBe('$(env:ALPHA_WEB_ORIGIN)/auth/login');
  });

  it("names the email password from Keycloak's vault, never the password or a substitution that would store it", () => {
    expect(realm.smtpServer.password).toBe('${vault.smtp-password}');
  });

  it('offers a password reset only with email, by a link that lasts 30 minutes (plan 1.5)', () => {
    expect(realm.resetPasswordAllowed).toBe('$(env:RESET_PASSWORD_ALLOWED:-false)');
    expect(realm.actionTokenGeneratedByUserLifespan).toBe(1800);
    expect(realm.actionTokenGeneratedByAdminLifespan).toBe(604_800); // an invite, 7 days (plan 3.4)
  });

  it('gives up on a mail server before Kong answers a reset, so a server that is down shows no account (plan 1.5)', () => {
    for (const k of ['connectionTimeout', 'timeout', 'writeTimeout']) expect(Number(realm.smtpServer[k])).toBeLessThan(RESET_ANSWER_AFTER_S * 1000);
  });
});

describe('REQ-5.2 realm.test.json', () => {
  it('is a superset of realm.json, path by path', () => {
    expect(missingPaths(realm, testRealm)).toEqual([]);
  });

  it('adds the test clients and the negative organizations', () => {
    expect(testRealm.clients.map((c: any) => c.clientId)).toEqual(['setpiece-edge', 'admin-cli', 'setpiece-alpha-web', 'setpiece-people', 'setpiece-test', 'setpiece-other']);
    const test = testRealm.clients[4];
    expect(test.directAccessGrantsEnabled).toBe(true);
    expect(test.attributes['access.token.lifespan']).toBe('30');
    expect(test.defaultClientScopes).toContain('setpiece-edge-claims');
    expect(testRealm.clients[5].defaultClientScopes).not.toContain('setpiece-edge-claims');
    const orgs = Object.fromEntries(testRealm.organizations.map((o: any) => [o.alias, o]));
    expect(orgs['unknown-tenant']).toBeDefined();
    expect(orgs['nil-tenant'].attributes.tenant_id).toEqual(['00000000-0000-0000-0000-000000000000']);
    expect(orgs['two-tenant-ids'].attributes.tenant_id).toHaveLength(2);
    const names = testRealm.users.map((u: any) => u.username);
    expect(names).toEqual(expect.arrayContaining(['test-dev', 'test-dev-2', 'test-no-org', 'test-two-orgs']));
    const memberOf = (u: string) => testRealm.organizations.filter((o: any) => (o.members ?? []).some((m: any) => m.username === u)).length;
    expect(memberOf('test-no-org')).toBe(0);
    expect(memberOf('test-two-orgs')).toBe(2);
    expect(memberOf('test-dev')).toBe(1);
    expect(memberOf('test-dev-2')).toBe(1);
  });

  // OP-415: the alpha session helper's client (spike R1, setpiece-alpha-web research/R1-session-helper.md R1.2).
  it('adds the alpha helper as a confidential client on its own origin, with the edge audience and a 60 s access token', () => {
    const alpha = testRealm.clients.find((c: any) => c.clientId === 'setpiece-alpha-web');
    expect(alpha).toMatchObject({
      publicClient: false,
      clientAuthenticatorType: 'client-secret',
      secret: '$(file:UTF-8:/run/secrets/keycloak-alpha-web-secret)',
      standardFlowEnabled: true,
      directAccessGrantsEnabled: false,
      redirectUris: ['$(env:ALPHA_WEB_ORIGIN)/auth/callback'],
      webOrigins: ['$(env:ALPHA_WEB_ORIGIN)'],
    });
    expect(alpha.defaultClientScopes).toContain('setpiece-edge-claims');
    expect(alpha.attributes).toMatchObject({
      'pkce.code.challenge.method': 'S256',
      'access.token.header.type.rfc9068': 'true',
      'access.token.lifespan': '60',
      'post.logout.redirect.uris': '$(env:ALPHA_WEB_ORIGIN)/*',
    });
  });

  it('puts name, preferred_username and email in the alpha client\'s ID token only, never the access token', () => {
    const alpha = testRealm.clients.find((c: any) => c.clientId === 'setpiece-alpha-web');
    const claims = alpha.protocolMappers.filter((m: any) => m.name !== 'client-id-claim');
    expect(claims.map((m: any) => m.name).sort()).toEqual(['email', 'name', 'preferred_username']);
    for (const m of claims) expect([m.config['id.token.claim'], m.config['access.token.claim']]).toEqual(['true', 'false']);
  });

  it('names the two dev-tenant people Alice and Bob (test-dev and test-dev-2)', () => {
    const user = (u: string) => testRealm.users.find((x: any) => x.username === u);
    expect([user('test-dev').firstName, user('test-dev').lastName]).toEqual(['Alice', 'Example']);
    expect([user('test-dev-2').firstName, user('test-dev-2').lastName]).toEqual(['Bob', 'Example']);
  });

  it('writes no literal password into either realm file', () => {
    for (const r of [realm, testRealm]) {
      const values: unknown[] = [];
      const walk = (v: any): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') {
          for (const [k, x] of Object.entries(v)) {
            if (k === 'password' || (k === 'value' && v.type === 'password')) values.push(x);
            walk(x);
          }
        }
      };
      walk(r);
      for (const x of values) expect(String(x)).toMatch(/^\$(\((file|env):|\{vault\.)/);
    }
    expect(JSON.stringify(testRealm)).toContain('$(file:UTF-8:/run/secrets/');
  });
});

describe('REQ-5.4 shared edge scope', () => {
  const edgeScope = 'setpiece-edge-claims';
  // setpiece-other is the deliberate exception: its tokens must lack the edge audience.
  // admin-cli is Keycloak's own, listed only to turn its password grant off; setpiece-people reads Keycloak's admin API.
  // Neither token names the edge in `aud`, so the edge refuses both.
  const notForTheEdge = ['admin-cli', 'setpiece-people'];
  const exceptions = ['setpiece-other'];

  it.each([['realm.json', realm], ['realm.test.json', testRealm]])('%s: the scope carries the audience mapper', (_n, r: any) => {
    const mappers = scopes(r)[edgeScope].protocolMappers.map((m: any) => m.protocolMapper);
    expect(mappers).toContain('oidc-audience-mapper');
  });

  // The session-note client_id mapper emitted nothing for a person (realm job), so the claim is a
  // hardcoded mapper on each client; this keeps a new client from missing it.
  it.each([['realm.json', realm], ['realm.test.json', testRealm]])('%s: every client has a client_id claim equal to its own id', (_n, r: any) => {
    const wrong = r.clients.filter((c: any) => !notForTheEdge.includes(c.clientId)).filter((c: any) => {
      const m = (c.protocolMappers ?? []).find((x: any) => x.config['claim.name'] === 'client_id');
      return m?.config['claim.value'] !== c.clientId || m.protocolMapper !== 'oidc-hardcoded-claim-mapper';
    });
    expect(wrong.map((c: any) => c.clientId)).toEqual([]);
  });

  it.each([['realm.json', realm], ['realm.test.json', testRealm]])('%s: every client lists the scope (the audience mapper)', (_n, r: any) => {
    const missing = r.clients.filter((c: any) => !notForTheEdge.includes(c.clientId) && !exceptions.includes(c.clientId) && !c.defaultClientScopes.includes(edgeScope));
    expect(missing.map((c: any) => c.clientId)).toEqual([]);
  });
});
