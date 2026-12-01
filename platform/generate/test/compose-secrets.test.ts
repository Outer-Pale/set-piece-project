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
  'pg/init.sql': 'select 1;\n',
};
const read = (p: string) => files[p]!;

describe('database role secrets are mounted only where the design says', () => {
  const decls = loadDeclarations(['edge-auth', 'sample', 'sample-peer'].map((n) => ({ path: `${n}.json`, text: text(n) })));
  const doc = parse(buildCompose(decls, read));
  const sources = (n: string): string[] => (doc.services[n].secrets ?? []).map((s: any) => (typeof s === 'string' ? s : s.source));

  it('no secret ending _owner or _cdc reaches anything but a migrate container (_cdc nowhere)', () => {
    for (const [name, svc] of Object.entries<any>(doc.services)) {
      if (name === 'pg-init-services') continue;
      for (const s of sources(name)) {
        if (/_cdc/.test(s)) throw new Error(`${name} mounts ${s}`);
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
