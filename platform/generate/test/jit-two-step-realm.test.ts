import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// JiT (plan 3.6): the two realm files a deploy imports. keycloak/init/two-step-check.mjs tries only the alpha's client.
const repoRoot = resolve(import.meta.dirname, '../../..');
const realms = ['realm.json', 'realm.test.json'].map((name) => [name, JSON.parse(readFileSync(join(repoRoot, 'keycloak', name), 'utf8'))] as const);

describe.each(realms)('jit two-step %s', (_name, realm: any) => {
  const mappersOf = (client: any): any[] => [
    ...(client.protocolMappers ?? []),
    ...(client.defaultClientScopes ?? []).flatMap((s: string) => realm.clientScopes.find((c: any) => c.name === s)?.protocolMappers ?? []),
  ];
  const inAccessToken = (client: any, mapper: string) => mappersOf(client).some((m) => m.protocolMapper === mapper && m.config['access.token.claim'] === 'true');

  it('jit-two-step-every-client: every client whose tokens the edge takes says how the person signed in, through the realm flows', () => {
    const clients = realm.clients.filter((c: any) => inAccessToken(c, 'oidc-audience-mapper'));
    expect(clients.map((c: any) => c.clientId)).toEqual(expect.arrayContaining(['setpiece-edge', 'setpiece-alpha-web']));
    for (const client of clients) {
      expect(inAccessToken(client, 'oidc-acr-mapper'), `${client.clientId} acr`).toBe(true);
      expect(inAccessToken(client, 'oidc-amr-mapper'), `${client.clientId} amr`).toBe(true);
      // A flow of the client's own, or other names for the levels, would get round what edge-auth reads.
      expect(client.authenticationFlowBindingOverrides ?? {}, client.clientId).toEqual({});
      expect(client.attributes?.['acr.loa.map'], client.clientId).toBeUndefined();
    }
  });

  it('jit-two-step-no-way-round: with an app set up, a new password always comes after its code, and no flow or action swaps the app without it', () => {
    const flows = new Map<string, any>(realm.authenticationFlows.map((f: any) => [f.alias, f]));
    expect(flows.size).toBe(realm.authenticationFlows.length);
    const configs = new Map<string, any>(realm.authenticatorConfig.map((c: any) => [c.alias, c.config]));
    const executions = [...flows.values()].flatMap((f) => f.authenticationExecutions);
    for (const e of executions) if (e.authenticatorFlow) expect(flows.has(e.flowAlias), e.flowAlias).toBe(true);
    // Keycloak's own step that lets whoever holds the emailed link set up a new app.
    expect(executions.map((e) => e.authenticator)).not.toContain('reset-otp');
    // Every code asked for is told to the services.
    const codes = executions.filter((e) => e.authenticator === 'auth-otp-form');
    expect(codes.length).toBeGreaterThan(0);
    for (const e of codes) expect(configs.get(e.authenticatorConfig)?.['default.reference.value']).toBe('otp');

    const steps = [...flows.get(realm.resetCredentialsFlow).authenticationExecutions].sort((a, b) => a.priority - b.priority);
    const asks = (e: any): boolean => {
      if (!e.authenticatorFlow) return e.authenticator === 'auth-otp-form' && e.requirement === 'REQUIRED';
      const inner = flows.get(e.flowAlias).authenticationExecutions;
      // A conditional flow runs for everyone with an app only when that is its one condition.
      const conditions = inner.filter((i: any) => i.authenticator?.startsWith('conditional-')).map((i: any) => i.authenticator);
      return ['REQUIRED', 'CONDITIONAL'].includes(e.requirement) && conditions.every((c: string) => c === 'conditional-user-configured') && inner.some(asks);
    };
    const code = steps.findIndex(asks);
    const password = steps.findIndex((e) => e.authenticator === 'reset-password');
    expect(code).toBeGreaterThan(-1);
    expect(password).toBeGreaterThan(code);
    expect(steps.map((e) => e.requirement)).not.toContain('ALTERNATIVE');

    const action = (alias: string) => realm.requiredActions.find((a: any) => a.alias === alias);
    expect(action('CONFIGURE_TOTP')).toMatchObject({ enabled: true, config: { max_auth_age: '0' } });
    expect(action('UPDATE_PASSWORD')).toMatchObject({ enabled: true, defaultAction: false, config: { max_auth_age: '0' } });
    expect(action('UPDATE_PROFILE')).toMatchObject({ enabled: false });
    expect(action('delete_credential')).toMatchObject({ enabled: false });
  });
});
