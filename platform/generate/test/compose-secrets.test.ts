import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildCompose } from '../compose.ts';
import { loadDeclarations } from '../inputs.ts';

const here = import.meta.dirname;
const text = (n: string) => readFileSync(join(here, `fixtures/compose-db/${n}.json`), 'utf8');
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
const read = (p: string) => files[p]!;

describe('database role secrets are mounted only where the design says', () => {
  const decls = loadDeclarations(['edge-auth', 'sample', 'sample-peer'].map((n) => ({ path: `${n}.json`, text: text(n) })));
  const doc = parse(buildCompose(decls, read));
  const sources = (n: string): string[] => (doc.services[n].secrets ?? []).map((s: any) => (typeof s === 'string' ? s : s.source));

  it('no secret ending _owner reaches anything but a migrate container, and _cdc reaches only connect', () => {
    for (const [name, svc] of Object.entries<any>(doc.services)) {
      if (name === 'pg-init-services') continue;
      for (const s of sources(name)) {
        if (/_cdc/.test(s) && name !== 'connect') throw new Error(`${name} mounts ${s}`);
        if (/_owner$/.test(s)) expect(name.endsWith('-migrate')).toBe(true);
      }
      void svc;
    }
  });
  it('each service mounts exactly its own _app password, never another database\'s', () => {
    expect(sources('sample').filter((s) => /_app$/.test(s))).toEqual(['sample_app']);
    expect(sources('sample-peer').filter((s) => /_app$/.test(s))).toEqual(['sample_peer_app']);
    expect(sources('sample-migrate')).toEqual(['sample_owner']);
    expect(sources('edge-auth').filter((s) => /_(app|owner)$/.test(s))).toEqual([]);
  });
  it('a service cannot reach another database\'s password by declaring a secret of the same name', () => {
    const d = JSON.parse(text('sample-peer'));
    d.secrets = ['sample_owner'];
    const bad = loadDeclarations([
      { path: 'sample.json', text: text('sample') },
      { path: 'sample-peer.json', text: JSON.stringify(d) },
    ]);
    let out: any;
    try {
      out = parse(buildCompose(bad, read));
    } catch {
      return; // refused at generation: right
    }
    const peer = (out.services['sample-peer'].secrets ?? []).map((s: any) => s.source);
    expect(peer).not.toContain('sample_owner');
  });
});

describe('kafka-init and connect extensions (D-18)', () => {
  const decls = loadDeclarations(['edge-auth', 'sample', 'sample-peer'].map((n) => ({ path: `${n}.json`, text: text(n) })));
  const doc = parse(buildCompose(decls, read));
  const src = (n: string): { source: string; target: string }[] => doc.services[n].secrets;
  it('connect gets sample_cdc at the path the connector reads', () => {
    expect(src('connect')).toEqual([{ source: 'sample_cdc', target: '/run/secrets/sample_cdc' }]);
    expect(doc.secrets.sample_cdc).toEqual({ file: './secrets/sample_cdc' });
  });
  it('kafka-init gets svc-sample, the generated script read-only, and a hash label over it', () => {
    expect(src('kafka-init')).toEqual([{ source: 'svc-sample', target: '/run/secrets/svc-sample' }]);
    expect(doc.secrets['svc-sample']).toEqual({ file: './secrets/svc-sample' });
    expect(doc.services['kafka-init'].volumes).toEqual([
      { type: 'bind', source: './kafka/init.sh', target: '/kafka/init.sh', read_only: true },
    ]);
    expect(doc.services['kafka-init'].labels['setpiece.config-hash']).toMatch(/^[0-9a-f]{64}$/);
  });
  it('the overrides carry no image, so Compose merges them onto the base services', () => {
    expect(doc.services['kafka-init'].image).toBeUndefined();
    expect(doc.services.connect.image).toBeUndefined();
  });
  it('a declared secret named svc-sample is refused (D-10)', () => {
    const d = JSON.parse(text('sample'));
    d.secrets = ['svc-sample'];
    expect(() => buildCompose(loadDeclarations([{ path: 'sample.json', text: JSON.stringify(d) }]), read)).toThrow(/svc-sample/);
  });
  it('no events, no overrides', () => {
    const none = parse(buildCompose(loadDeclarations([{ path: 'sample-peer.json', text: text('sample-peer') }]), read));
    expect(none.services['kafka-init']).toBeUndefined();
    expect(none.services.connect).toBeUndefined();
  });
});

describe('the service Kafka password (D-28)', () => {
  const doc = (names: string[]) =>
    parse(buildCompose(loadDeclarations(names.map((n) => ({ path: `${n}.json`, text: text(n) }))), read));
  it('gives a subscribing service svc-<name> at /run/secrets/chassis/kafka-password', () => {
    expect(doc(['sample']).services.sample.secrets).toContainEqual({ source: 'svc-sample', target: '/run/secrets/chassis/kafka-password' });
  });
  it('gives a service without subscriptions, or without events, no Kafka secret and no connector', () => {
    const d = doc(['edge-auth', 'sample-peer']);
    for (const n of ['edge-auth', 'sample-peer']) {
      expect(JSON.stringify(d.services[n].secrets ?? [])).not.toContain('kafka-password');
      expect(d.services[`${n}-connector`]).toBeUndefined();
    }
  });
});
