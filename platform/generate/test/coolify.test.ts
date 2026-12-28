import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { buildCoolify } from '../coolify.ts';

const root = join(import.meta.dirname, '../../..');
const read = (p: string): string => readFileSync(join(root, p), 'utf8');
const pins = {
  IMAGE_INIT: 'ghcr.io/outer-pale/setpiece-init@sha256:aaaa',
  IMAGE_EDGE_AUTH: 'ghcr.io/outer-pale/edge-auth@sha256:bbbb',
  IMAGE_PERMISSIONS: 'ghcr.io/outer-pale/permissions@sha256:cccc',
  IMAGE_PEOPLE: 'ghcr.io/outer-pale/people@sha256:ffff',
  IMAGE_SAMPLE: 'ghcr.io/outer-pale/sample@sha256:dddd',
  IMAGE_SAMPLE_SINK: 'ghcr.io/outer-pale/sample-sink@sha256:eeee',
};
type Svc = Record<string, unknown> & { environment?: Record<string, string>; labels?: Record<string, string> };
const text = buildCoolify(read('compose.base.yaml'), read('compose.services.yaml'), pins);
const doc = parse(text) as { name?: string; services: Record<string, Svc>; secrets: Record<string, { file: string }> };

describe('compose.coolify.yaml (OP-465)', () => {
  it('has every base and generated service, plus setup, the alpha helper and the backup', () => {
    const want = [
      ...Object.keys((parse(read('compose.base.yaml')) as { services: object }).services),
      ...Object.keys((parse(read('compose.services.yaml')) as { services: object }).services),
      'setup',
      'session',
      'backup',
    ];
    expect(Object.keys(doc.services).sort()).toEqual([...new Set(want)].sort());
  });

  it('needs no scripts/compose: no config-hash labels and no IMAGE_ variable without a default', () => {
    expect(text).not.toContain('use scripts/compose');
    expect(text).not.toContain('setpiece.config-hash');
    expect(text).not.toMatch(/\$\{IMAGE_[A-Z_]+:\?/);
    expect(doc.services['edge-auth']!.image).toBe(`\${IMAGE_EDGE_AUTH:-${pins.IMAGE_EDGE_AUTH}}`);
    expect(doc.services['fga-init']!.image).toBe(`\${IMAGE_INIT:-${pins.IMAGE_INIT}}`);
  });

  it('leaves the project name to Coolify', () => {
    expect(doc.name).toBeUndefined();
  });

  it('requires PUBLIC_URL and ALPHA_WEB_ORIGIN instead of defaulting to localhost', () => {
    expect(text).not.toContain('${PUBLIC_URL:-');
    expect(text).not.toContain('${ALPHA_WEB_ORIGIN:-');
    expect(doc.services.keycloak!.environment!.KC_HOSTNAME).toBe('${PUBLIC_URL:?}');
    expect(doc.services.session!.environment!.ORIGIN).toBe('${ALPHA_WEB_ORIGIN:?}');
  });

  it("puts Kong behind Coolify's proxy: no published port, a plain listener, the client address from X-Forwarded-For", () => {
    const kong = doc.services.kong!;
    expect(kong.ports).toBeUndefined();
    expect(kong.environment!.KONG_PROXY_LISTEN).toBe('0.0.0.0:8443 ssl, 0.0.0.0:8000');
    expect(kong.environment!.KONG_REAL_IP_HEADER).toBe('X-Forwarded-For');
    expect(kong.environment!.KONG_TRUSTED_IPS).toBe('${KONG_TRUSTED_IPS:-127.0.0.1/32}');
  });

  it('writes the secrets in a setup one-shot that only scripts/coolify-up starts', () => {
    const setup = doc.services.setup!;
    expect(setup.profiles).toEqual(['setup']);
    expect(setup.entrypoint).toEqual(['bash', 'scripts/secrets-init']);
    // Coolify reads a source that does not start with ./, /, ~ or .. as a named volume.
    expect(setup.volumes).toEqual(['./:/repo']);
    expect(doc.secrets['kong_tls.crt']!.file).toBe('./secrets/kong_tls.crt');
  });

  it('runs the alpha helper on the edge network with its client secret and Kong certificate', () => {
    const s = doc.services.session!;
    expect(s.networks).toEqual(['edge']);
    expect(s.environment!.TRUSTED_PROXIES).toBe('${ALPHA_TRUSTED_PROXIES:-}');
    expect(s.secrets).toEqual([
      { source: 'keycloak_alpha_web_secret', target: '/run/secrets/chassis/keycloak_alpha_web_secret' },
      { source: 'kong_tls.crt', target: '/run/secrets/chassis/kong_tls.crt' },
    ]);
  });

  it('keeps the backup, which reads every secret, on a network only Postgres and the Collector share', () => {
    const b = doc.services.backup!;
    expect(b.image).toBe(`\${IMAGE_INIT:-${pins.IMAGE_INIT}}`);
    expect(b.volumes).toEqual(['./secrets:/secrets:ro']);
    expect(b.cap_drop).toEqual(['ALL']);
    expect(Object.entries(doc.services).filter(([, s]) => (s.networks as string[] | undefined)?.includes('backup')).map(([n]) => n).sort()).toEqual(['backup', 'otel-collector', 'postgres']);
  });

  it("keeps edge to Kong and the helper: Kong believes a client address from any container on it", () => {
    const on = Object.entries(doc.services).filter(([, s]) => Object.keys(s.networks ?? {}).includes('edge') || (Array.isArray(s.networks) && s.networks.includes('edge')));
    expect(on.map(([name]) => name).sort()).toEqual(['kong', 'session']);
  });

  it('has no env_file, which Coolify drops unless committed: the OpenFGA ids come in as variables', () => {
    expect(text).not.toContain('env_file');
    for (const name of ['sample', 'permissions']) {
      expect(doc.services[name]!.environment).toMatchObject({ AUTHZ__STORE_ID: '${AUTHZ__STORE_ID:-}', AUTHZ__MODEL_ID: '${AUTHZ__MODEL_ID:-}' });
    }
  });

  it('gives only Keycloak the outgoing mail network, and only Keycloak and Grafana the email password', () => {
    const withMail = Object.keys(doc.services).filter((n) => (doc.services[n]!.networks as string[] | undefined)?.includes('mail'));
    const withPassword = Object.keys(doc.services).filter((n) => JSON.stringify(doc.services[n]!.secrets ?? []).includes('smtp_password'));
    expect(withMail).toEqual(['keycloak']);
    expect(withPassword).toEqual(['keycloak', 'otel-lgtm']);
  });

  // Plan 3.1: Coolify still runs the people image from before its database until the release moves the pin.
  it('starts people without its database steps only while the pin is the image from before them', () => {
    const at = (IMAGE_PEOPLE: string) => (parse(buildCoolify(read('compose.base.yaml'), read('compose.services.yaml'), { ...pins, IMAGE_PEOPLE })) as typeof doc).services;
    const old = at('ghcr.io/outer-pale/people@sha256:0484aeb24af5b1ebe44bdc0a3cb066f33aa6973f66f6fe05441d55a8fe884736');
    expect(Object.keys(old).filter((n) => n.startsWith('people'))).toEqual(['people']);
    expect(old.people!.depends_on).toBeUndefined();
    const now = at(pins.IMAGE_PEOPLE);
    expect(Object.keys(now).filter((n) => n.startsWith('people')).sort()).toEqual(['people', 'people-connector', 'people-migrate']);
    expect(Object.keys(now.people!.depends_on as object)).toEqual(expect.arrayContaining(['people-connector', 'people-migrate']));
    // Every service that another waits for is in the file, on either pin.
    for (const all of [old, now]) {
      for (const { depends_on: on = {} } of Object.values(all)) {
        for (const d of Array.isArray(on) ? on : Object.keys(on as object)) expect(Object.keys(all)).toContain(d);
      }
    }
  });

  it('fails without a pin for an image', () => {
    const { IMAGE_SAMPLE: _, ...rest } = pins;
    expect(() => buildCoolify(read('compose.base.yaml'), read('compose.services.yaml'), rest)).toThrow(/IMAGE_SAMPLE/);
  });
});

describe('merging the generated file into the base (OP-465)', () => {
  it("keeps the base's fields of a service the generated file extends, as Compose's -f merge does", () => {
    const kafkaInit = doc.services['kafka-init']!;
    expect(kafkaInit.image).toBeDefined();
    expect(kafkaInit.secrets).toContain('kafka_admin');
    expect(kafkaInit.secrets).toContainEqual({ source: 'svc-sample', target: '/run/secrets/svc-sample' });
    expect(doc.services.kong!.depends_on).toBeDefined();
    expect(doc.services.kong!.healthcheck).toBeDefined();
  });
});
