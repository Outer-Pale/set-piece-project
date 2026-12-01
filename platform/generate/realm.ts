import type { Tenants } from './tenants.ts';

export const REALM_NAME = 'setpiece';
export const EDGE_CLIENT_ID = 'setpiece-edge';
export const EDGE_SCOPE_NAME = 'setpiece-edge-claims';
export const ORGANIZATION_SCOPE_NAME = 'organization';
export const ACCESS_TOKEN_ALG = 'RS256';

/**
 * The deploy realm (design-checkpoint 4.6 "Keycloak realm as code", five settings):
 * 1 audience mapper (edge client in aud), 2 organization as a default client scope,
 * 3 addOrganizationAttributes on the Organization Membership mapper,
 * 4 at+jwt header type on each client, 5 client_id claim mapper.
 * The exact mapper JSON is an assumption (RESEARCH A5) that the realm CI job (plan 02-05) proves.
 */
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
    redirectUris: [],
    defaultClientScopes: [ORGANIZATION_SCOPE_NAME, EDGE_SCOPE_NAME],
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
      {
        name: 'client-id-claim',
        protocol: 'openid-connect',
        protocolMapper: 'oidc-usersessionmodel-note-mapper',
        config: {
          'user.session.note': 'clientId',
          'claim.name': 'client_id',
          'jsonType.label': 'String',
          'id.token.claim': 'false',
          'access.token.claim': 'true',
          'introspection.token.claim': 'true',
        },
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
    defaultDefaultClientScopes: [ORGANIZATION_SCOPE_NAME],
    clientScopes: [edgeScope, organizationScope],
    clients: [edgeClient],
    organizations: tenants.tenants.map((t) => ({
      alias: t.alias,
      name: t.name,
      enabled: true,
      attributes: { tenant_id: [t.id] },
    })),
  };
}
