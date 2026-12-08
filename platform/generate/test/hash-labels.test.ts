import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { HASH_LABEL } from '../compose.ts';

// Plan 03-13 (D-14, E06 CP-2): every service with a bind mount that is not reloaded in place carries the
// config-hash label, so a changed file recreates its container, and only through scripts/compose.
const root = join(import.meta.dirname, '../../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
type Volume = string | { type?: string; source?: string };
type Service = { volumes?: Volume[]; labels?: Record<string, string> };
const services = (p: string) => (parse(read(p)) as { services: Record<string, Service> }).services;

const exempt = read('platform/hash-exempt.txt')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));
const norm = (s: string) => s.replace(/^\.\//, '').replace(/\/$/, '');
const binds = (s: Service): string[] =>
  (s.volumes ?? []).flatMap((v) => {
    if (typeof v === 'string') return v.startsWith('./') ? [norm(v.split(':')[0]!)] : [];
    return v.type === 'bind' && v.source ? [norm(v.source)] : [];
  });
const hashed = (s: Service) => binds(s).filter((b) => !exempt.includes(b));
const compose = read('scripts/compose');

describe('hash labels', () => {
  it('the exempt list names only reloaded directories, pg/hba.d among them', () => {
    expect(exempt).toContain('pg/hba.d');
    for (const e of exempt) expect(e).not.toMatch(/\.(ya?ml|conf|sql|json)$/);
  });

  const base = services('compose.base.yaml');
  for (const [name, s] of Object.entries(base).filter(([, s]) => hashed(s).length > 0)) {
    it(`compose.base.yaml: ${name} requires a hash variable that scripts/compose exports`, () => {
      const m = /^\$\{([A-Z0-9_]+_HASH):\?use scripts\/compose\}$/.exec(s.labels?.[HASH_LABEL] ?? '');
      expect(m, `${name} label`).not.toBeNull();
      const line = compose.split('\n').find((l) => l.trim().startsWith(`${m![1]} `));
      expect(line, `${m![1]} in scripts/compose`).toBeDefined();
      for (const b of hashed(s)) expect(line!.split(/\s+/).slice(1), `${name} hashes ${b}`).toContain(b);
    });
  }

  it('compose.services.yaml: every bind-mounting service has a literal 64-hex label', () => {
    for (const [name, s] of Object.entries(services('compose.services.yaml'))) {
      if (hashed(s).length === 0) continue;
      expect(s.labels?.[HASH_LABEL], name).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
