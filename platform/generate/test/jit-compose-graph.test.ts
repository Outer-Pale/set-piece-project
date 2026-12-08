import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { generate, readInputs } from '../main.ts';

// Phase 4 adds <svc>-connector one-shots, makes each events service wait for its connector, and makes Kong wait for
// every routed service to be healthy. Compose refuses a dependency cycle or a missing target, and a `service_healthy`
// wait on a container without a health check, or a `service_completed_successfully` wait on a long-running one, never
// finishes. This checks the merged graph of compose.base.yaml and the generated compose.services.yaml.
const repoRoot = join(import.meta.dirname, '../../..');

type Svc = { depends_on?: string[] | Record<string, { condition?: string }>; healthcheck?: unknown; restart?: string };

const deps = (s: Svc | undefined): Record<string, string> => {
  const d = s?.depends_on;
  if (!d) return {};
  if (Array.isArray(d)) return Object.fromEntries(d.map((n) => [n, 'service_started']));
  return Object.fromEntries(Object.entries(d).map(([n, v]) => [n, v?.condition ?? 'service_started']));
};

function merged(): Record<string, { deps: Record<string, string>; healthcheck: boolean; restart: string | undefined }> {
  const base = (parse(readFileSync(join(repoRoot, 'compose.base.yaml'), 'utf8')) as { services: Record<string, Svc> }).services;
  const genText = generate(readInputs(repoRoot)).get('compose.services.yaml')!;
  const gen = (parse(genText) as { services: Record<string, Svc> }).services;
  const out: Record<string, { deps: Record<string, string>; healthcheck: boolean; restart: string | undefined }> = {};
  for (const layer of [base, gen]) {
    for (const [name, s] of Object.entries(layer)) {
      const prev = out[name];
      out[name] = {
        deps: { ...(prev?.deps ?? {}), ...deps(s) },
        healthcheck: s.healthcheck !== undefined ? !(s.healthcheck as { disable?: boolean }).disable : (prev?.healthcheck ?? false),
        restart: s.restart ?? prev?.restart,
      };
    }
  }
  return out;
}

describe('jit: the merged Compose dependency graph can come up', () => {
  const m = merged();

  it('includes the Phase 4 edges: each events service waits for its connector, Kong waits for the routed services', () => {
    expect(m['sample']!.deps['sample-connector']).toBe('service_completed_successfully');
    expect(m['sample-sink']!.deps['sample-sink-connector']).toBe('service_completed_successfully');
    expect(m['kong']!.deps['sample']).toBe('service_healthy');
  });

  it('every depends_on target is a defined service', () => {
    for (const [name, s] of Object.entries(m)) {
      for (const t of Object.keys(s.deps)) expect(m[t], `${name} depends on undefined ${t}`).toBeDefined();
    }
  });

  it('every service_healthy target has a health check, and every service_completed_successfully target is a one-shot', () => {
    for (const [name, s] of Object.entries(m)) {
      for (const [t, cond] of Object.entries(s.deps)) {
        if (cond === 'service_healthy') expect(m[t]!.healthcheck, `${name} waits for ${t} healthy`).toBe(true);
        if (cond === 'service_completed_successfully') expect(m[t]!.restart, `${name} waits for ${t} to complete`).toBe('no');
      }
    }
  });

  it('has no dependency cycle', () => {
    const state = new Map<string, 'visiting' | 'done'>();
    const visit = (n: string, path: string[]): void => {
      if (state.get(n) === 'done') return;
      if (state.get(n) === 'visiting') throw new Error(`dependency cycle: ${[...path, n].join(' -> ')}`);
      state.set(n, 'visiting');
      for (const t of Object.keys(m[n]?.deps ?? {})) visit(t, [...path, n]);
      state.set(n, 'done');
    };
    for (const n of Object.keys(m)) expect(() => visit(n, [])).not.toThrow();
  });
});
