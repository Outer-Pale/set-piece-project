import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildCompose } from '../compose.ts';
import { loadDeclarations } from '../inputs.ts';

const here = import.meta.dirname;
const fixture = (n: string) => ({ path: `${n}.json`, text: readFileSync(join(here, `fixtures/compose-db/${n}.json`), 'utf8') });
const load = (...names: string[]) => loadDeclarations(names.map(fixture));
const files: Record<string, string> = {
  'deploy/tenants.yaml': 'tenants: []\n',
  'edge-auth/clients.json': '{"routes":{}}\n',
  'kong/kong.yaml': '_format_version: "3.0"\n',
  'kong/access-log.conf': 'log_format setpiece x;\n',
  'pg/init.sql': 'select 1;\n',
  'kafka/init.sh': '#!/usr/bin/env bash\n',
  'connect/sample.json': '{"name":"cdc-sample"}\n',
  'platform/index.json': '{}\n',
};
const read = (over: Record<string, string> = {}) => (p: string) => ({ ...files, ...over })[p]!;
const build = (names: string[], over: Record<string, string> = {}) => parse(buildCompose(load(...names), read(over)));

describe('tracer: a database service gets its migrate container and waits for it (CP-1, D-09, D-12)', () => {
  const doc = build(['sample']);
  it('makes sample depend on sample-migrate completing successfully', () => {
    expect(doc.services.sample.depends_on['sample-migrate'].condition).toBe('service_completed_successfully');
  });
  it('gives sample-migrate only the owner secret, at the one db-password path', () => {
    expect(doc.services['sample-migrate'].secrets).toEqual([
      { source: 'sample_owner', target: '/run/secrets/chassis/db-password' },
    ]);
  });
});

describe('tracer: connector entry for sample (D-21, E7-G-7)', () => {
  const doc = build(['sample']);
  const c = doc.services['sample-connector'];
  it('makes sample wait for its connector to complete', () => {
    expect(doc.services.sample.depends_on['sample-connector'].condition).toBe('service_completed_successfully');
  });
  it('runs connector-up.sh from the pinned-or-required init image on the data network only', () => {
    expect(c.image).toBe('${IMAGE_INIT:?}');
    // The image's ENTRYPOINT is connector-up.sh; a command that repeated it gave the script three arguments and a usage error.
    expect(c.command).toEqual(['cdc-sample', '/connect/sample.json']);
    expect(c.networks).toEqual(['data']);
    expect(c.restart).toBe('no');
    expect(c.environment).toEqual({ CONNECT_URL: 'http://connect:8083', CONNECTOR_TIMEOUT_S: '120' });
  });
  it('waits for kafka-init and sample-migrate to complete and for connect to be healthy', () => {
    expect(c.depends_on).toEqual({
      'kafka-init': { condition: 'service_completed_successfully' },
      'sample-migrate': { condition: 'service_completed_successfully' },
      connect: { condition: 'service_healthy' },
    });
  });
  it('mounts connect/sample.json read-only, with a hash label over it and no secret', () => {
    expect(c.volumes).toEqual([{ type: 'bind', source: './connect/sample.json', target: '/connect/sample.json', read_only: true }]);
    const label = c.labels['setpiece.config-hash'];
    expect(label).toMatch(/^[0-9a-f]{64}$/);
    expect(build(['sample'], { 'connect/sample.json': '{"name":"x"}\n' }).services['sample-connector'].labels['setpiece.config-hash']).not.toBe(label);
    expect(c.secrets).toBeUndefined();
  });
  it('carries every 4.12b hardening key, no health check, and the connector log tag', () => {
    expect(c.cap_drop).toEqual(['ALL']);
    expect(c.security_opt).toEqual(['no-new-privileges:true']);
    expect(c.user).toBe('65532:65532');
    expect(c.read_only).toBe(true);
    expect(c.tmpfs).toEqual(['/tmp']);
    expect(c.mem_limit).toBe('64m');
    expect(c.pids_limit).toBeGreaterThan(0);
    expect(c.healthcheck).toBeUndefined();
    expect(c.logging.options.tag).toBe('sample-connector');
  });
  it('makes no connector for a service without events', () => {
    const d = build(['edge-auth', 'sample-peer']);
    expect(Object.keys(d.services).filter((n) => n.endsWith('-connector'))).toEqual([]);
    expect(d.services['sample-peer'].depends_on?.['sample-peer-connector']).toBeUndefined();
  });
});

const all = ['edge-auth', 'sample', 'sample-peer'];
const sources = (s: { secrets?: { source: string }[] }) => (s.secrets ?? []).map((x) => x.source);

describe('pg-init-services and the migrate containers', () => {
  const doc = build(all);
  const names = Object.keys(doc.services);
  it('makes one pg-init-services and a migrate per database service, none for edge-auth', () => {
    expect(names.filter((n) => n === 'pg-init-services')).toHaveLength(1);
    expect(names).toContain('sample-migrate');
    expect(names).toContain('sample-peer-migrate');
    expect(names).not.toContain('edge-auth-migrate');
  });
  it('runs init.sql as the superuser from a mounted password file, never a literal (T-03-43)', () => {
    const p = doc.services['pg-init-services'];
    expect(p.image).toMatch(/^postgres@sha256:[0-9a-f]{64}$/);
    expect(p.restart).toBe('no');
    expect(p.entrypoint).toEqual(['sh', '-c']);
    expect(p.command[0]).toContain('-v ON_ERROR_STOP=1 -h postgres -U postgres -f /pg/init.sql');
    expect(p.command[0]).toContain('/run/secrets/postgres_password');
    expect(p.environment).toBeUndefined();
    expect(p.depends_on).toEqual({ postgres: { condition: 'service_healthy' } });
    expect(p.volumes).toEqual([{ type: 'bind', source: './pg/init.sql', target: '/pg/init.sql', read_only: true }]);
  });
  it('mounts every verifier under /run/secrets/pg-init and the superuser secret', () => {
    const s = doc.services['pg-init-services'].secrets;
    expect(s).toContain('postgres_password');
    expect(s).toContainEqual({ source: 'sample_peer_owner_scram', target: '/run/secrets/pg-init/sample_peer_owner.scram' });
    expect(s.filter((x: unknown) => typeof x === 'object')).toHaveLength(6);
  });
  it('hardens each one-shot like a service, with no healthcheck (4.12b, T-03-41)', () => {
    for (const n of ['pg-init-services', 'sample-migrate', 'sample-peer-migrate']) {
      const s = doc.services[n];
      expect(s.cap_drop).toEqual(['ALL']);
      expect(s.security_opt).toEqual(['no-new-privileges:true']);
      expect(s.user).toBe('65532:65532');
      expect(s.read_only).toBe(true);
      expect(s.tmpfs).toEqual(['/tmp']);
      expect(s.mem_limit).toBeTruthy();
      expect(s.pids_limit).toBeGreaterThan(0);
      expect(s.restart).toBe('no');
      expect(s.healthcheck).toBeUndefined();
    }
  });
  it('runs chassis migrate from the service image and waits for pg-init-services (D-09)', () => {
    const m = doc.services['sample-migrate'];
    expect(m.image).toBe('${IMAGE_SAMPLE:?}');
    expect(m.entrypoint).toEqual(['/nodejs/bin/node']);
    expect(m.command.slice(1, 3)).toEqual(['migrate', '--service']);
    expect(m.depends_on).toEqual({ 'pg-init-services': { condition: 'service_completed_successfully' } });
  });
  it('keeps every generated container off the data network and defines no base service (CP-1)', () => {
    // Only the one-shot <svc>-connector joins data (D-21, T-04-41).
    for (const [n, s] of Object.entries<{ networks?: string[] }>(doc.services)) {
      if (!n.endsWith('-connector')) expect(s.networks ?? []).not.toContain('data');
    }
    for (const n of ['postgres', 'openfga', 'pg-init']) expect(names).not.toContain(n);
  });
  it('mounts the owner password only in <svc>-migrate and the app password only in the service (PG-6)', () => {
    for (const [name, db] of [['sample', 'sample'], ['sample-peer', 'sample_peer']] as const) {
      for (const n of names.filter((x) => x !== `${name}-migrate` && x !== 'pg-init-services')) {
        expect(sources(doc.services[n])).not.toContain(`${db}_owner`);
      }
      expect(sources(doc.services[`${name}-migrate`])).toEqual([`${db}_owner`]);
      expect(sources(doc.services[name]).filter((x) => x.endsWith('_app'))).toEqual([`${db}_app`]);
      expect(doc.services[name].secrets.find((x: { source: string }) => x.source === `${db}_app`).target).toBe('/run/secrets/chassis/db-password');
    }
  });
  it('mounts no verifier in any container built from a service image (PG-6)', () => {
    for (const [n, s] of Object.entries<{ image?: string; secrets?: { source: string }[] }>(doc.services)) {
      if (n === 'pg-init-services' || !s.image?.startsWith('${IMAGE_')) continue;
      expect(sources(s).filter((x) => x.endsWith('_scram'))).toEqual([]);
    }
  });
  it('defines a top-level secret file for every per-database secret it mounts', () => {
    expect(doc.secrets.sample_owner).toEqual({ file: './secrets/sample_owner' });
    expect(doc.secrets.sample_peer_app_scram).toEqual({ file: './secrets/sample_peer_app.scram' });
    expect(doc.secrets.postgres_password).toBeUndefined();
  });
  it('labels pg-init-services with the sha256 of pg/init.sql (CP-2, D-14)', () => {
    const label = doc.services['pg-init-services'].labels['setpiece.config-hash'];
    expect(label).toMatch(/^[0-9a-f]{64}$/);
    expect(build(all, { 'pg/init.sql': 'select 2;\n' }).services['pg-init-services'].labels['setpiece.config-hash']).not.toBe(label);
  });
  it('adds nothing for a fleet with no database', () => {
    const d = build(['edge-auth']);
    expect(Object.keys(d.services)).toEqual(['edge-auth', 'kong']);
    expect(d.secrets).toBeUndefined();
  });
});

describe('authz mounts (D-28, D-30, Pitfall 8)', () => {
  const variant = (name: string, mutate: (d: Record<string, any>) => void) => {
    const d = JSON.parse(readFileSync(join(here, 'fixtures/compose-db/sample.json'), 'utf8'));
    d.service.name = name;
    d.http.routes = d.http.routes.map((r: { path: string }) => ({ ...r, path: r.path.replace('/v1/', `/v1/${name}/`) }));
    mutate(d);
    return { path: `${name}.json`, text: JSON.stringify(d) };
  };
  const authz = { model: 'src/authz/model.fga', relations: [] };
  const decls = loadDeclarations([
    fixture('edge-auth'),
    variant('permissions', (d) => {
      d.uses = ['openfga'];
    }),
    variant('sample', (d) => {
      d.authz = authz;
      d.calls = ['permissions'];
      d.uses = ['openfga'];
    }),
    variant('plain', () => {}),
  ]);
  const doc = parse(buildCompose(decls, read({ 'connect/plain.json': '{}\n', 'connect/permissions.json': '{}\n' })));
  const svc = doc.services;
  const env = [{ path: './generated/fga.env', required: false }];

  it('compose-fga-env: sample (authz) and permissions have env_file with required: false', () => {
    expect(svc.sample.env_file).toEqual(env);
    expect(svc.permissions.env_file).toEqual(env);
    expect(svc.plain.env_file).toBeUndefined();
  });
  it('compose-openfga-key: both mount openfga-key at /run/secrets/chassis/openfga-key', () => {
    const m = { source: 'openfga-key', target: '/run/secrets/chassis/openfga-key' };
    expect(svc.sample.secrets).toContainEqual(m);
    expect(svc.permissions.secrets).toContainEqual(m);
    expect(svc.plain.secrets).not.toContainEqual(m);
  });
  it('compose-own-client-secret: sample mounts only client-sample, at /run/secrets/chassis/client-secret', () => {
    const clients = (n: string) => (svc[n].secrets as { source: string }[]).filter((s) => s.source.startsWith('client-'));
    expect(clients('sample')).toEqual([{ source: 'client-sample', target: '/run/secrets/chassis/client-secret' }]);
    expect(clients('permissions')).toEqual([]);
    expect(clients('plain')).toEqual([]);
  });
  it('compose-edge-auth-all-clients: edge-auth mounts client-sample under /run/secrets/chassis/clients/', () => {
    expect(svc['edge-auth'].secrets).toContainEqual({ source: 'client-sample', target: '/run/secrets/chassis/clients/sample' });
    expect((svc['edge-auth'].secrets as { source: string }[]).filter((s) => s.source.startsWith('client-'))).toHaveLength(1);
  });
  it('compose-no-openfga-depends-on: no depends_on names openfga', () => {
    for (const n of Object.keys(svc)) expect(Object.keys(svc[n].depends_on ?? {})).not.toContain('openfga');
  });
  it('compose-top-level-secrets: client-<svc> and openfga-key are files under ./secrets/', () => {
    expect(doc.secrets['client-sample']).toEqual({ file: './secrets/client-sample' });
    expect(doc.secrets['openfga-key']).toEqual({ file: './secrets/openfga_preshared_key' });
    expect(doc.secrets['client-plain']).toBeUndefined();
  });
});
