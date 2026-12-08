import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import https from 'node:https';
import { ROOT } from './target.ts';

// The host tests call Kong the way scripts/data-check does: the certificate file is verified on every request, a person's
// access token comes from Keycloak's public route, and the token is never written to a log or an assertion message.
// Nothing is read at import time, so `vitest list` works on a machine with no secrets.
const env = (name: string, fallback: string): string => process.env[name] ?? fallback;

const base = () => new URL(env('EDGE_BASE_URL', 'https://localhost'));
const cacert = () => readFileSync(env('EDGE_CACERT', `${ROOT}secrets/kong_tls.crt`));
const password = () => readFileSync(env('EDGE_TEST_PASSWORD_FILE', `${ROOT}secrets/keycloak_test_user_password`), 'utf8').replace(/\r?\n$/, '');
export const EXAMPLES_PATH = env('EXAMPLES_PATH', '/v1/examples');

export interface HttpResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: () => unknown;
}

export function request(method: string, path: string, opts: { headers?: Record<string, string>; body?: string } = {}): Promise<HttpResult> {
  const url = new URL(path, base());
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      { method, ca: cacert(), headers: { ...(opts.body === undefined ? {} : { 'content-length': String(Buffer.byteLength(opts.body)) }), ...opts.headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json: () => JSON.parse(text) as unknown });
        });
      },
    );
    req.setTimeout(30_000, () => req.destroy(new Error(`${method} ${url.pathname} timed out`)));
    req.on('error', reject);
    req.end(opts.body);
  });
}

export interface Claims {
  sub: string;
  exp: number;
  tenant_id: string;
  client_id?: string;
  [k: string]: unknown;
}

/** The payload of a JWT, decoded without checking it (the edge does that); used to learn the person's sub and tenant. */
export function claimsOf(token: string): Claims {
  return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8')) as Claims;
}

let cached: { token: string; exp: number } | undefined;

/** The test person's access token, fetched through Kong's public route like scripts/edge-check does. Cached until 30 s before it expires. */
export async function accessToken(): Promise<string> {
  if (cached && cached.exp * 1000 - Date.now() > 30_000) return cached.token;
  const form = new URLSearchParams({
    client_id: 'setpiece-test',
    username: env('EDGE_TEST_USER', 'test-dev'),
    password: password(),
    grant_type: 'password',
    scope: 'openid organization',
  }).toString();
  const r = await request('POST', '/realms/setpiece/protocol/openid-connect/token', {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  // The failure message carries the status only: the body of a token response can echo the request.
  if (r.status !== 200) throw new Error(`token request answered ${r.status}`);
  const token = (r.json() as { access_token: string }).access_token;
  cached = { token, exp: claimsOf(token).exp };
  return token;
}

export async function person(): Promise<Claims> {
  const claims = claimsOf(await accessToken());
  // Keycloak's organization claim, { <alias>: { tenant_id: [<id>] } }, which edge-auth resolves the tenant from (plan 04-29).
  const orgs = Object.values((claims.organization ?? {}) as Record<string, { tenant_id?: string[] }>);
  const tenant = orgs.length === 1 ? orgs[0]!.tenant_id?.[0] : undefined;
  if (!tenant) throw new Error(`the test person's token has ${orgs.length} organizations, want one with a tenant_id`);
  return { ...claims, tenant_id: tenant };
}

export interface CallOptions {
  body?: unknown;
  headers?: Record<string, string>;
}

/** A call to Kong as the test person. */
export async function edgeCall(method: string, path: string, opts: CallOptions = {}): Promise<HttpResult> {
  const token = await accessToken();
  return request(method, path, {
    headers: {
      authorization: `Bearer ${token}`,
      ...(opts.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...opts.headers,
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

export interface Made {
  status: number;
  id: string;
  etag: string;
}

/** POST /v1/examples. `id` and `etag` are empty when the answer was not a 201. */
export async function createExample(name: string, headers: Record<string, string> = {}): Promise<Made> {
  const r = await edgeCall('POST', EXAMPLES_PATH, { body: { name }, headers: { 'idempotency-key': randomUUID(), ...headers } });
  if (r.status !== 201) return { status: r.status, id: '', etag: '' };
  return { status: 201, id: (r.json() as { id: string }).id, etag: String(r.headers.etag ?? '') };
}

/** PATCH with If-Match set to the ETag the caller holds. Returns the new ETag. */
export async function renameExample(id: string, etag: string, name: string): Promise<Made> {
  const r = await edgeCall('PATCH', `${EXAMPLES_PATH}/${id}`, { body: { name }, headers: { 'if-match': etag } });
  return { status: r.status, id, etag: String(r.headers.etag ?? '') };
}
