/** One source for both sides of D-06: edge-auth's issuer and where every other service reads its keys. */
export const EDGE_AUTH = {
  service: 'edge-auth',
  issuer: 'http://edge-auth:8080',
  jwksPath: '/.well-known/jwks.json',
  jwksRoute: 'GET /.well-known/jwks.json',
} as const;

export const edgeAuthJwksUrl = (): string => `${EDGE_AUTH.issuer}${EDGE_AUTH.jwksPath}`;
