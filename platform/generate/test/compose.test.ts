import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildCompose } from '../compose.ts';
import { loadDeclarations } from '../inputs.ts';

const here = import.meta.dirname;
const text = (n: string) => readFileSync(join(here, `fixtures/declarations/${n}.json`), 'utf8');
const sampleText = text('sample');
const load = (...names: string[]) => loadDeclarations(names.map((n) => ({ path: `${n}.json`, text: text(n) })));
const loadDb = (...names: string[]) =>
  loadDeclarations(names.map((n) => ({ path: `${n}.json`, text: readFileSync(join(here, `fixtures/compose-db/${n}.json`), 'utf8') })));
const sample = () => load('sample');
const fixedFiles: Record<string, string> = {
  'deploy/tenants.yaml': 'tenants: []\n',
  'edge-auth/clients.json': '{"routes":{}}\n',
  'kong/kong.yaml': '_format_version: "3.0"\n',
  'kong/access-log.conf': 'log_format setpiece x;\n',
  'pg/init.sql': 'select 1;\n',
  'kafka/init.sh': '#!/usr/bin/env bash\n',
  'connect/sample.json': '{"name":"cdc-sample"}\n',
  'platform/index.json': '{}\n',
};
const fixed = (p: string): string => fixedFiles[p]!;

describe('golden', () => {
  it('compose.services.yaml for the edge-auth, sample and sample-peer fixtures matches the golden file', () => {
    const golden = join(here, 'golden/compose.services.yaml');
    const out = buildCompose(loadDb('edge-auth', 'sample', 'sample-peer'), fixed);
    if (process.env.UPDATE_GOLDEN) writeFileSync(golden, out);
    expect(out).toBe(readFileSync(golden, 'utf8'));
  });
});

describe('the sample entry', () => {
  const doc = parse(buildCompose(sample(), fixed));
  const s = doc.services.sample;
  it('takes its image from IMAGE_SAMPLE and sits on the services network', () => {
    expect(s.image).toBe('${IMAGE_SAMPLE:?}');
    expect(s.networks).toEqual(['services']);
  });
  it('has the exec-form health check and the 30 s drain grace (REQ-3.12, REQ-3.13)', () => {
    expect(s.healthcheck).toEqual({
      test: ['CMD', '/nodejs/bin/node', '/app/node_modules/@outer-pale/chassis-core/bin/health.js'],
      interval: '5s',
      retries: 3,
      start_period: '60s',
    });
    expect(s.stop_grace_period).toBe('30s');
  });
  it('is hardened (4.12b, T-02-24)', () => {
    expect(s.read_only).toBe(true);
    expect(s.cap_drop).toEqual(['ALL']);
    expect(s.security_opt).toEqual(['no-new-privileges:true']);
    expect(s.user).toBe('65532:65532');
    expect(s.tmpfs).toEqual(['/tmp']);
    expect(s.mem_limit).toBeTruthy();
    expect(s.pids_limit).toBeGreaterThan(0);
  });
  it('logs through fluentd without blocking the service (T-02-26)', () => {
    expect(s.logging.driver).toBe('fluentd');
    expect(s.logging.options['fluentd-async']).toBe('true');
    expect(s.logging.options.mode).toBe('non-blocking');
  });
  it('resends log lines the Collector did not acknowledge (REQ-3.10)', () => {
    expect(s.logging.options['fluentd-request-ack']).toBe('true');
  });
  it('names itself to telemetry', () => {
    expect(s.environment.OTEL_SERVICE_NAME).toBe('sample');
    expect(s.environment.OTEL_EXPORTER_OTLP_ENDPOINT).toMatch(/^http:\/\//);
  });
  it('exports metrics every 15 s, inside every alert\'s for period (06-07)', () => {
    expect(s.environment.OTEL_METRIC_EXPORT_INTERVAL).toBe('15000');
  });
  it('has no migrate or connector entries without a database declaration', () => {
    expect(Object.keys(doc.services).filter((n) => /-(migrate|connector)$/.test(n))).toEqual([]);
  });
});

describe('uses and secrets', () => {
  const withExtras = () => {
    const d = JSON.parse(sampleText);
    d.uses = ['postgres', 'kafka'];
    d.secrets = ['sample_db_password'];
    return loadDeclarations([{ path: 'sample.json', text: JSON.stringify(d) }]);
  };
  const s = parse(buildCompose(withExtras(), fixed)).services.sample;
  it('waits for each used service to be healthy', () => {
    expect(s.depends_on).toEqual({ kafka: { condition: 'service_healthy' }, postgres: { condition: 'service_healthy' } });
  });
  it('mounts each declared secret long form at /run/secrets/chassis/<name> (D-10)', () => {
    expect(s.secrets).toEqual([{ source: 'sample_db_password', target: '/run/secrets/chassis/sample_db_password' }]);
  });
});

describe('edge-auth from the platform-services table', () => {
  const read = (over: Record<string, string> = {}) => (p: string) => ({ ...fixedFiles, ...over })[p]!;
  const build = (over: Record<string, string> = {}) => parse(buildCompose(load('edge-auth', 'sample'), read(over)));
  const doc = build();
  const edge = doc.services['edge-auth'];

  it('sits on services and idp and waits for keycloak-init-check to complete', () => {
    expect(edge.networks).toEqual(['services', 'idp']);
    expect(edge.depends_on['keycloak-init-check'].condition).toBe('service_completed_successfully');
  });
  it('mounts tenants.yaml and clients.json read-only and the signing key as a secret file', () => {
    expect(edge.volumes).toEqual([
      { type: 'bind', source: './deploy/tenants.yaml', target: '/etc/edge-auth/tenants.yaml', read_only: true },
      { type: 'bind', source: './edge-auth/clients.json', target: '/etc/edge-auth/clients.json', read_only: true },
      { type: 'bind', source: './platform/index.json', target: '/etc/chassis/platform/index.json', read_only: true },
    ]);
    expect(edge.secrets).toEqual([
      { source: 'edge_auth_signing_key', target: '/run/secrets/chassis/edge_auth_signing_key' },
    ]);
  });
  it('is still hardened like every other entry', () => {
    expect(edge.read_only).toBe(true);
    expect(edge.cap_drop).toEqual(['ALL']);
    expect(edge.stop_grace_period).toBe('30s');
  });
  it('labels edge-auth with the sha256 of tenants.yaml plus clients.json', () => {
    const label = edge.labels['setpiece.config-hash'];
    expect(label).toMatch(/^[0-9a-f]{64}$/);
    expect(build({ 'edge-auth/clients.json': '{"routes":{ }}\n' }).services['edge-auth'].labels['setpiece.config-hash']).not.toBe(label);
    expect(build({ 'deploy/tenants.yaml': 'tenants: [ ]\n' }).services['edge-auth'].labels['setpiece.config-hash']).not.toBe(label);
  });
  it('gives sample a config-hash label over the platform index only (D-23)', () => {
    expect(doc.services.sample.labels['setpiece.config-hash']).toMatch(/^[0-9a-f]{64}$/);
  });
  it('adds a kong override that holds the hash of kong.yaml and its access log format, and starts Kong after the services it routes to', () => {
    expect(Object.keys(doc.services.kong)).toEqual(['labels', 'depends_on']);
    expect(doc.services.kong.depends_on.sample).toEqual({ condition: 'service_healthy' });
    expect(doc.services.kong.depends_on['edge-auth']).toBeUndefined();
    const label = doc.services.kong.labels['setpiece.config-hash'];
    expect(label).toMatch(/^[0-9a-f]{64}$/);
    expect(build({ 'kong/kong.yaml': 'x: 1\n' }).services.kong.labels['setpiece.config-hash']).not.toBe(label);
    expect(build({ 'kong/access-log.conf': 'x;\n' }).services.kong.labels['setpiece.config-hash']).not.toBe(label);
  });

  it('gives sample and edge-auth one issuer from one constant, and a JWKS URL on the declared route (D-06)', () => {
    const issuer = doc.services.sample.environment.AUTH__ISSUER;
    expect(issuer).toBe(edge.environment.EDGE_AUTH_ISSUER);
    const declared = load('edge-auth')[0].http.routes.map((r) => `${r.method} ${r.path}`);
    const jwksPath = new URL(doc.services.sample.environment.AUTH__JWKS_URL).pathname;
    expect(declared).toContain(`GET ${jwksPath}`);
    expect(doc.services.sample.environment.AUTH__JWKS_URL).toBe(`${issuer}${jwksPath}`);
  });
  it('refuses an edge-auth that does not declare the JWKS route', () => {
    const d = JSON.parse(text('edge-auth'));
    d.http.routes = d.http.routes.filter((r: any) => r.path !== '/.well-known/jwks.json');
    const decl = loadDeclarations([{ path: 'e.json', text: JSON.stringify(d) }]);
    expect(() => buildCompose(decl, read())).toThrow(/jwks/);
  });
  it('does not invent a hash for a file it cannot read', () => {
    expect(() => buildCompose(load('sample'), () => { throw new Error('unreadable'); })).toThrow('unreadable');
  });
});
