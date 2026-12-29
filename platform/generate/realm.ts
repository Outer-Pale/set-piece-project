import type { Tenants } from './tenants.ts';

export const REALM_NAME = 'setpiece';
export const EDGE_CLIENT_ID = 'setpiece-edge';
export const EDGE_SCOPE_NAME = 'setpiece-edge-claims';
export const ORGANIZATION_SCOPE_NAME = 'organization';
/** Keycloak's own name for the scope that adds `sub`. A realm imported with its own clientScopes has no
 * built-in scopes, so it is defined here; edge-auth requires `sub` (plan 02-25's edge run found it missing). */
export const BASIC_SCOPE_NAME = 'basic';
export const ACCESS_TOKEN_ALG = 'RS256';
/** The deployment's public origin, filled in at import by keycloak-config-cli from keycloak-init's
 * PUBLIC_URL (the same variable that sets Keycloak's KC_HOSTNAME). OP-409: a browser sign-in needs a
 * redirect URI; any path on the deployment's own origin is allowed until the front end's session
 * design names its callback (ADR 0024, still open). */
export const PUBLIC_URL_SUBSTITUTION = '$(env:PUBLIC_URL)';

/** How long Keycloak waits for the mail server to connect, and for each of its answers. Keycloak sends the reset email
 * before it answers the person, so this stays under Kong's RESET_ANSWER_AFTER_S (kong.ts): a mail server that is down
 * then can't show that an account exists. Keycloak's own default is 10 s. */
export const SMTP_TIMEOUT_MS = 3000;
/** Outgoing email, from keycloak-init's SMTP_ variables (keycloak/init/import.sh works out ssl, starttls and auth). The defaults
 * are "no email", for an import that sets none. The password stays out of the realm: Keycloak reads it from its file vault. */
export const SMTP_SERVER = {
  host: '$(env:SMTP_HOST:-)',
  port: '$(env:SMTP_PORT:-465)',
  from: '$(env:SMTP_FROM:-setpiece@localhost)', // Keycloak refuses an empty one, even with no host,
  user: '$(env:SMTP_USER:-)',
  password: '${vault.smtp-password}',
  ssl: '$(env:SMTP_SSL:-false)',
  starttls: '$(env:SMTP_STARTTLS:-false)',
  auth: '$(env:SMTP_AUTH:-false)',
  connectionTimeout: String(SMTP_TIMEOUT_MS),
  timeout: String(SMTP_TIMEOUT_MS),
  writeTimeout: String(SMTP_TIMEOUT_MS),
};

/**
 * The deploy realm (design-checkpoint 4.6 "Keycloak realm as code", five settings):
 * 1 audience mapper (edge client in aud), 2 organization as a default client scope,
 * 3 addOrganizationAttributes on the Organization Membership mapper,
 * 4 at+jwt header type on each client, 5 client_id claim mapper (per client, see clientIdMapper).
 * The realm CI job (plan 02-05) proves the mapper JSON against a real Keycloak.
 */
/**
 * The client_id claim. The session-note mapper the plan assumed (RESEARCH A5, note 'clientId') puts
 * nothing in a person's token (plan 02-05, realm job), so each client carries a hardcoded claim equal
 * to its own id. It cannot live in the shared scope, so the realm test checks every client has one.
 */
function clientIdMapper(clientId: string) {
  return {
    name: 'client-id-claim',
    protocol: 'openid-connect',
    protocolMapper: 'oidc-hardcoded-claim-mapper',
    config: {
      'claim.name': 'client_id',
      'claim.value': clientId,
      'jsonType.label': 'String',
      'id.token.claim': 'false',
      'access.token.claim': 'true',
      'introspection.token.claim': 'true',
    },
  };
}

/** The theme in keycloak/theme, mounted into Keycloak under this name (compose.base.yaml). */
export const THEME_NAME = 'setpiece';

/** The `acr` of a sign-in that asked for two steps and got them, and the `amr` entry of one that used the code. */
export const TWO_STEP_LEVEL = '2';
export const OTP_REFERENCE = 'otp';
export const BROWSER_FLOW = 'setpiece browser';
export const RESET_FLOW = 'setpiece reset credentials';
/** How long the code counts, in seconds: Keycloak's longest session (ssoSessionMaxLifespan's default), so for all of it. */
const STEP_LASTS_S = '36000';

/**
 * Two-step sign-in (plan 3.6; docs/designs/org-admin.md, "Two-step sign-in"). These are Keycloak 26.8's own `browser` and
 * `reset credentials` flows, without what this realm doesn't use, and with two changes:
 * - A sign-in may ask for level 2 (`acr_values=2`), which asks for a code from an app and, of someone who has no app yet,
 *   to set one up. The password doesn't last (level 1's age of 0), so asking for level 2 in a browser that is already signed
 *   in asks for it again. Someone who has an app is asked for its code at every sign-in, as in Keycloak's own flow.
 * - A password reset asks for that code. Keycloak's own lets whoever holds the link set up a new app in its place.
 * The required actions are Keycloak's own too, with a change each: nobody changes their own name or email address, a link to the page that adds an app asks for a new
 * sign-in first (Keycloak allows 5 minutes), and no page removes one. The others stay as they are (keycloak/init/import.sh).
 * keycloak/init/two-step-check.mjs tries all of it.
 */
function signInFlows(): { authenticationFlows: Json[]; authenticatorConfig: Json[]; requiredActions: Json[] } {
  const step = (authenticator: string, requirement: string, authenticatorConfig?: string): Json => ({
    authenticator,
    requirement,
    ...(authenticatorConfig === undefined ? {} : { authenticatorConfig }),
    authenticatorFlow: false,
  });
  const inner = (flowAlias: string, requirement: string): Json => ({ flowAlias, requirement, authenticatorFlow: true });
  const flow = (alias: string, topLevel: boolean, executions: Json[]): Json => ({
    alias,
    providerId: 'basic-flow',
    topLevel,
    builtIn: false,
    authenticationExecutions: executions.map((e, i) => ({ ...e, priority: (i + 1) * 10 })),
  });
  const hasApp = step('conditional-user-configured', 'REQUIRED');
  return {
    authenticationFlows: [
      flow(BROWSER_FLOW, true, [
        step('auth-cookie', 'ALTERNATIVE'),
        inner('setpiece organization', 'ALTERNATIVE'),
        inner('setpiece forms', 'ALTERNATIVE'),
      ]),
      flow('setpiece organization', false, [inner('setpiece organization member', 'CONDITIONAL')]),
      flow('setpiece organization member', false, [hasApp, step('organization', 'ALTERNATIVE')]),
      flow('setpiece forms', false, [
        inner('setpiece password', 'CONDITIONAL'),
        inner('setpiece two-step asked for', 'CONDITIONAL'),
        inner('setpiece two-step set up', 'CONDITIONAL'),
      ]),
      flow('setpiece password', false, [
        step('conditional-level-of-authentication', 'REQUIRED', 'setpiece level 1'),
        step('auth-username-password-form', 'REQUIRED'),
      ]),
      flow('setpiece two-step asked for', false, [
        step('conditional-level-of-authentication', 'REQUIRED', 'setpiece level 2'),
        step('auth-otp-form', 'REQUIRED', 'setpiece code asked for'),
      ]),
      flow('setpiece two-step set up', false, [
        hasApp,
        step('conditional-credential', 'REQUIRED', 'setpiece no code yet'),
        step('auth-otp-form', 'REQUIRED', 'setpiece code'),
      ]),
      flow(RESET_FLOW, true, [
        step('reset-credentials-choose-user', 'REQUIRED'),
        step('reset-credential-email', 'REQUIRED'),
        inner('setpiece reset two-step', 'CONDITIONAL'),
        step('reset-password', 'REQUIRED'),
      ]),
      flow('setpiece reset two-step', false, [hasApp, step('auth-otp-form', 'REQUIRED', 'setpiece reset code')]),
    ],
    authenticatorConfig: [
      { alias: 'setpiece level 1', config: { 'loa-condition-level': '1', 'loa-max-age': '0' } },
      { alias: 'setpiece level 2', config: { 'loa-condition-level': TWO_STEP_LEVEL, 'loa-max-age': STEP_LASTS_S } },
      { alias: 'setpiece no code yet', config: { credentials: 'otp', included: 'false' } },
      ...['setpiece code asked for', 'setpiece code', 'setpiece reset code'].map((alias) => ({
        alias,
        config: { 'default.reference.value': OTP_REFERENCE, 'default.reference.maxAge': STEP_LASTS_S },
      })),
    ],
    requiredActions: [
      // The current password every time (Harry, 29 Dec 2026). Keycloak's default asks nobody who signed in within 5 minutes.
      { alias: 'UPDATE_PASSWORD', name: 'Update Password', providerId: 'UPDATE_PASSWORD', enabled: true, defaultAction: false, priority: 30, config: { max_auth_age: '0' } },
      // Off (plan 3.13): it let anyone change their own name and email address, unchecked, to a colleague's, or send their own
      // password reset elsewhere. Nothing in the app opens it.
      { alias: 'UPDATE_PROFILE', name: 'Update Profile', providerId: 'UPDATE_PROFILE', enabled: false, defaultAction: false, priority: 40 },
      { alias: 'CONFIGURE_TOTP', name: 'Configure OTP', providerId: 'CONFIGURE_TOTP', enabled: true, defaultAction: false, priority: 54, config: { max_auth_age: '0' } },
      { alias: 'delete_credential', name: 'Delete Credential', providerId: 'delete_credential', enabled: false, defaultAction: false, priority: 110 },
    ],
  };
}

export function buildRealm(tenants: Tenants): Record<string, unknown> {
  const edgeClient = {
    clientId: EDGE_CLIENT_ID,
    name: EDGE_CLIENT_ID,
    enabled: true,
    protocol: 'openid-connect',
    publicClient: true,
    standardFlowEnabled: true,
    directAccessGrantsEnabled: false,
    serviceAccountsEnabled: false,
    redirectUris: [`${PUBLIC_URL_SUBSTITUTION}/*`],
    webOrigins: [PUBLIC_URL_SUBSTITUTION],
    protocolMappers: [clientIdMapper(EDGE_CLIENT_ID)],
    defaultClientScopes: [BASIC_SCOPE_NAME, ORGANIZATION_SCOPE_NAME, EDGE_SCOPE_NAME],
    attributes: {
      'access.token.header.type.rfc9068': 'true',
      'access.token.signed.response.alg': ACCESS_TOKEN_ALG,
      'pkce.code.challenge.method': 'S256',
    },
  };

  const edgeScope = {
    name: EDGE_SCOPE_NAME,
    protocol: 'openid-connect',
    attributes: { 'include.in.token.scope': 'false', 'display.on.consent.screen': 'false' },
    protocolMappers: [
      {
        name: 'edge-audience',
        protocol: 'openid-connect',
        protocolMapper: 'oidc-audience-mapper',
        config: {
          'included.client.audience': EDGE_CLIENT_ID,
          'id.token.claim': 'false',
          'access.token.claim': 'true',
          'introspection.token.claim': 'true',
        },
      },
      // Plan 3.6: edge-auth reads from these whether the session used two-step sign-in (TWO_STEP_LEVEL, OTP_REFERENCE).
      ...(['acr', 'amr'] as const).map((claim) => ({
        name: claim,
        protocol: 'openid-connect',
        protocolMapper: `oidc-${claim}-mapper`,
        config: { 'id.token.claim': 'false', 'access.token.claim': 'true', 'introspection.token.claim': 'true' },
      })),
    ],
  };

  const basicScope = {
    name: BASIC_SCOPE_NAME,
    protocol: 'openid-connect',
    attributes: { 'include.in.token.scope': 'false', 'display.on.consent.screen': 'false' },
    protocolMappers: [
      {
        name: 'sub',
        protocol: 'openid-connect',
        protocolMapper: 'oidc-sub-mapper',
        config: { 'access.token.claim': 'true', 'introspection.token.claim': 'true' },
      },
    ],
  };

  const organizationScope = {
    name: ORGANIZATION_SCOPE_NAME,
    protocol: 'openid-connect',
    attributes: { 'include.in.token.scope': 'true', 'display.on.consent.screen': 'false' },
    protocolMappers: [
      {
        name: 'organization',
        protocol: 'openid-connect',
        protocolMapper: 'oidc-organization-membership-mapper',
        config: {
          addOrganizationAttributes: 'true',
          addOrganizationId: 'false',
          'id.token.claim': 'true',
          'access.token.claim': 'true',
          'introspection.token.claim': 'true',
        },
      },
    ],
  };

  return {
    realm: REALM_NAME,
    enabled: true,
    organizationsEnabled: true,
    defaultSignatureAlgorithm: ACCESS_TOKEN_ALG,
    // Skeleton review M2: lock an account after repeated wrong passwords (Keycloak's default thresholds), refuse short
    // passwords, and turn off the password grant on Keycloak's built-in public admin-cli client, which every realm gets.
    bruteForceProtected: true,
    passwordPolicy: 'length(12) and notUsername',
    // Plan 1.5: a person who forgot their password gets a link by email, so only once there is email (import.sh). The
    // link lasts 30 minutes: Keycloak's 5 is short for a slow email.
    resetPasswordAllowed: '$(env:RESET_PASSWORD_ALLOWED:-false)',
    actionTokenGeneratedByUserLifespan: 1800,
    // Plan 3.6: how long the page that sets up two-step sign-in works (the one for a new password too), 30 minutes. After
    // Keycloak's 5 it starts again from the password with a new code to scan, and someone may have an app to install first.
    accessCodeLifespanUserAction: 1800,
    // Plan 3.4: how long an emailed invite works, 7 days. Keycloak has one setting for every email an admin sends, so an
    // admin's password reset must ask for a shorter one of its own.
    actionTokenGeneratedByAdminLifespan: 604800,
    browserFlow: BROWSER_FLOW,
    resetCredentialsFlow: RESET_FLOW,
    ...signInFlows(),
    loginTheme: THEME_NAME,
    emailTheme: THEME_NAME,
    smtpServer: SMTP_SERVER,
    clientScopes: [basicScope, edgeScope, organizationScope],
    clients: [edgeClient, { clientId: 'admin-cli', publicClient: true, directAccessGrantsEnabled: false }, alphaWebClient(edgeClient), PEOPLE_CLIENT],
    users: [PEOPLE_SERVICE_ACCOUNT],
    organizations: tenants.tenants.map((t) => ({
      alias: t.alias,
      name: t.name,
      enabled: true,
      attributes: { tenant_id: [t.id] },
      // Plan 3.3: where someone goes once they accept an invite: the app's sign-in, which finds them already signed in.
      redirectUrl: `${ALPHA_WEB_ORIGIN_SUBSTITUTION}/auth/login`,
    })),
  };
}

/** Plan 2.2: the people service's own login, the one exception to ADR 0014's "services never talk to the identity
 * provider" (its note of 25 Dec 2026). It has no sign-in flow and no edge audience, so edge-auth refuses its token. */
export const PEOPLE_CLIENT_ID = 'setpiece-people';
export const PEOPLE_SECRET_SUBSTITUTION = '$(file:UTF-8:/run/secrets/keycloak-people-secret)';
const PEOPLE_CLIENT = {
  clientId: PEOPLE_CLIENT_ID,
  name: PEOPLE_CLIENT_ID,
  enabled: true,
  protocol: 'openid-connect',
  publicClient: false,
  clientAuthenticatorType: 'client-secret',
  secret: PEOPLE_SECRET_SUBSTITUTION,
  standardFlowEnabled: false,
  directAccessGrantsEnabled: false,
  serviceAccountsEnabled: true,
  // Keycloak's own scope. Since 26.8.2 its admin API answers 401 to a token without it.
  defaultClientScopes: [BASIC_SCOPE_NAME, 'kc-admin-api'],
};
/** The first two read: with only view-organizations the member list is refused, and with query-users in place of
 * view-users it comes back empty. manage-organizations sends and cancels invites (plan 3.4), and manage-users turns an
 * account off and on, signs a person out and emails them a password reset (plan 3.5). Keycloak has no smaller roles for
 * these: together they can also change or delete any organization, person or password in the realm, and give anyone these
 * same roles, but no other admin role (keycloak/init/people-login-check.sh). */
const PEOPLE_SERVICE_ACCOUNT = {
  username: `service-account-${PEOPLE_CLIENT_ID}`,
  enabled: true,
  serviceAccountClientId: PEOPLE_CLIENT_ID,
  clientRoles: { 'realm-management': ['view-organizations', 'view-users', 'manage-organizations', 'manage-users'] },
};

export const TEST_CLIENT_ID = 'setpiece-test';
export const OTHER_CLIENT_ID = 'setpiece-other';
/** The test users' shared password comes from a mounted secret file through keycloak-config-cli
 * variable substitution; it is never written into the file. The exact syntax and secret name are
 * confirmed by plan 02-05's realm job. */
export const TEST_PASSWORD_SUBSTITUTION = '$(file:UTF-8:/run/secrets/keycloak-test-password)';
/** OP-415: the alpha session helper's client (spike R1: a confidential client, RFC 10017 6.1.3.1). Its secret is a
 * secrets-init file the helper mounts too; its origin comes from keycloak-init's ALPHA_WEB_ORIGIN. In both realms since
 * OP-463, so a deployed platform can sign people in to the alpha. */
export const ALPHA_WEB_CLIENT_ID = 'setpiece-alpha-web';
export const ALPHA_WEB_SECRET_SUBSTITUTION = '$(file:UTF-8:/run/secrets/keycloak-alpha-web-secret)';
export const ALPHA_WEB_ORIGIN_SUBSTITUTION = '$(env:ALPHA_WEB_ORIGIN)';

const NIL_TENANT_ID = '00000000-0000-0000-0000-000000000000';

type Json = Record<string, any>;

/** The alpha session helper's client (OP-415), in both realms since OP-463: the alpha is deployed (Harry, 24 Dec 2026). */
function alphaWebClient(baseClient: Json): Json {
  // ID token (and userinfo) only, so the access token Kong and edge-auth see is the same as setpiece-edge's (R1 note).
  const idTokenClaim = (name: string, protocolMapper: string, config: Record<string, string>) => ({
    name,
    protocol: 'openid-connect',
    protocolMapper,
    config: { 'id.token.claim': 'true', 'access.token.claim': 'false', 'userinfo.token.claim': 'true', ...config },
  });
  const userAttribute = (claim: string, attribute: string) =>
    idTokenClaim(claim, 'oidc-usermodel-attribute-mapper', { 'user.attribute': attribute, 'claim.name': claim, 'jsonType.label': 'String' });
  return {
    ...baseClient,
    clientId: ALPHA_WEB_CLIENT_ID,
    name: ALPHA_WEB_CLIENT_ID,
    publicClient: false,
    clientAuthenticatorType: 'client-secret',
    secret: ALPHA_WEB_SECRET_SUBSTITUTION,
    // Where Keycloak's error and "password changed" pages link back to.
    baseUrl: `${ALPHA_WEB_ORIGIN_SUBSTITUTION}/`,
    redirectUris: [`${ALPHA_WEB_ORIGIN_SUBSTITUTION}/auth/callback`],
    webOrigins: [ALPHA_WEB_ORIGIN_SUBSTITUTION],
    protocolMappers: [
      clientIdMapper(ALPHA_WEB_CLIENT_ID),
      idTokenClaim('name', 'oidc-full-name-mapper', {}),
      userAttribute('preferred_username', 'username'),
      userAttribute('email', 'email'),
    ],
    // 60 s so every e2e run exercises the helper's refresh; the post-logout URI is kept for a front-channel logout,
    // though the helper logs out on the back channel (R1.3).
    attributes: {
      ...baseClient.attributes,
      'access.token.lifespan': '60',
      'post.logout.redirect.uris': `${ALPHA_WEB_ORIGIN_SUBSTITUTION}/*`,
    },
  };
}

/**
 * The test realm: one full realm, everything in buildRealm plus test clients, the negative-case
 * organizations and the test users. Never a layer on top of realm.json (RESEARCH Pitfall 3);
 * additions are appended so every realm.json path keeps its value.
 */
export function buildTestRealm(tenants: Tenants): Record<string, unknown> {
  const realm = buildRealm(tenants) as Json;
  const baseClient = realm.clients[0] as Json;
  const devAlias = tenants.tenants[0]!.alias;

  const testClient = {
    ...baseClient,
    clientId: TEST_CLIENT_ID,
    name: TEST_CLIENT_ID,
    protocolMappers: [clientIdMapper(TEST_CLIENT_ID)],
    directAccessGrantsEnabled: true,
    attributes: { ...baseClient.attributes, 'access.token.lifespan': '30' },
  };
  // No edge audience scope: its tokens carry the wrong aud (and no client_id claim).
  const otherClient = {
    ...baseClient,
    clientId: OTHER_CLIENT_ID,
    name: OTHER_CLIENT_ID,
    protocolMappers: [clientIdMapper(OTHER_CLIENT_ID)],
    directAccessGrantsEnabled: true,
    defaultClientScopes: [BASIC_SCOPE_NAME, ORGANIZATION_SCOPE_NAME],
  };

  const negativeOrgs = [
    { alias: 'unknown-tenant', name: 'Not in tenants.yaml', enabled: true, attributes: { tenant_id: ['1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9'] } },
    { alias: 'nil-tenant', name: 'Nil tenant id', enabled: true, attributes: { tenant_id: [NIL_TENANT_ID] } },
    {
      alias: 'two-tenant-ids',
      name: 'Two tenant ids',
      enabled: true,
      attributes: { tenant_id: ['2c3d4e5f-6071-4829-93a4-b5c6d7e8f9a0', '3d4e5f60-7182-493a-a4b5-c6d7e8f9a0b1'] },
    },
  ];
  const members: Record<string, string[]> = {
    // test-dev-2 is the second person of the dev tenant, for the host authz tests (plan 05-30: anne and bob).
    [devAlias]: ['test-dev', 'test-dev-2', 'test-two-orgs'],
    'unknown-tenant': ['test-unknown', 'test-two-orgs'],
    'nil-tenant': ['test-nil'],
    'two-tenant-ids': ['test-two-ids'],
  };
  const organizations = [...realm.organizations, ...negativeOrgs].map((o: Json) => ({
    ...o,
    ...(members[o.alias] ? { members: members[o.alias]!.map((username) => ({ username })) } : {}),
  }));

  const userNames = ['test-dev', 'test-dev-2', 'test-unknown', 'test-nil', 'test-two-ids', 'test-no-org', 'test-two-orgs'];
  // OP-415: the alpha's two people, shown by name in the front end; usernames stay as every check expects.
  const names: Record<string, [string, string]> = { 'test-dev': ['Alice', 'Example'], 'test-dev-2': ['Bob', 'Example'] };
  const users = userNames.map((username) => ({
    username,
    enabled: true,
    emailVerified: true,
    // Keycloak's user profile requires these; without them login fails with "Account is not fully set up".
    firstName: names[username]?.[0] ?? 'Test',
    lastName: names[username]?.[1] ?? username,
    email: `${username}@example.test`,
    credentials: [{ type: 'password', value: TEST_PASSWORD_SUBSTITUTION, temporary: false }],
  }));

  return { ...realm, clients: [...realm.clients, testClient, otherClient], organizations, users: [...realm.users, ...users] };
}
