import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildClients } from '../clients.ts';
import { DeclarationsError, loadDeclarations, readDeclarationFiles, servedRoutes, type Declarations } from '../inputs.ts';
import { buildKong } from '../kong.ts';
import { routeConstants } from './lua-decode.ts';

const here = import.meta.dirname;
const repoRoot = resolve(here, '../../..');
const fixture = (name: string) => ({ path: name, text: readFileSync(join(here, 'fixtures/declarations', name), 'utf8') });

/** Every ROUTE constant in every post-function of a kong.yaml text, decoded. */
function kongRoutes(kongYaml: string): string[] {
  const doc = parse(kongYaml);
  const out: string[] = [];
  for (const svc of doc.services ?? []) {
    for (const r of svc.routes) {
      for (const p of r.plugins) {
        if (p.name === 'post-function') for (const lua of p.config.access as string[]) out.push(...routeConstants(lua));
      }
    }
  }
  return out;
}

function expectConsistent(declarations: Declarations[], kongYaml: string, clientsJson: string): void {
  const clients = JSON.parse(clientsJson) as { schemaVersion: number; routes: Record<string, { service: string; timeoutMs: number }> };
  const fromKong = new Set(kongRoutes(kongYaml));
  const fromClients = new Set(Object.keys(clients.routes));
  for (const k of fromKong) expect(fromClients.has(k), `clients.json lacks ${k}`).toBe(true);
  for (const k of fromClients) expect(fromKong.has(k), `kong.yaml lacks ${k}`).toBe(true);
  expect(fromKong.size).toBe(fromClients.size);
  for (const d of declarations) {
    for (const r of servedRoutes(d)) {
      const entry = clients.routes[`${r.method} ${r.path}`]!;
      expect(entry.service).toBe(d.service.name);
      expect(entry.timeoutMs).toBe(r.timeoutMs);
    }
  }
}

describe('kong.yaml and clients.json cannot drift (REQ-5.17)', () => {
  it('agree for the sample and edge-auth fixtures', () => {
    const d = loadDeclarations([fixture('sample.json'), fixture('edge-auth.json'), fixture('permissions.json')]);
    const clients = buildClients(d);
    expectConsistent(d, buildKong(d), clients);
    expect(Object.keys(JSON.parse(clients).routes)).toEqual(['GET /v1/examples/{id}']);
  });
  it('agree for the committed outputs', () => {
    const d = loadDeclarations(readDeclarationFiles(repoRoot));
    expectConsistent(
      d,
      readFileSync(join(repoRoot, 'kong/kong.yaml'), 'utf8'),
      readFileSync(join(repoRoot, 'edge-auth/clients.json'), 'utf8'),
    );
  });
  it('fails when a key is missing on either side', () => {
    const d = loadDeclarations([fixture('sample.json')]);
    const kong = buildKong(d);
    const clients = JSON.parse(buildClients(d));
    expect(() => expectConsistent(d, kong, JSON.stringify({ ...clients, routes: {} }))).toThrow();
    expect(() => expectConsistent(d, kong, JSON.stringify({ ...clients, routes: { ...clients.routes, 'GET /v1/extra': clients.routes['GET /v1/examples/{id}'] } }))).toThrow();
  });
  it('fails when a service or timeout differs from the declaration', () => {
    const d = loadDeclarations([fixture('sample.json')]);
    const clients = JSON.parse(buildClients(d));
    clients.routes['GET /v1/examples/{id}'].timeoutMs = 1;
    expect(() => expectConsistent(d, buildKong(d), JSON.stringify(clients))).toThrow();
  });
  it('clients: the calls part lists each service\'s declared audiences', () => {
    const sample = fixture('sample.json');
    const d = loadDeclarations([{ ...sample, text: sample.text.replace('"calls": []', '"calls": ["permissions"]') }, fixture('permissions.json')]);
    const out = buildClients(d);
    expect(JSON.parse(out).calls).toEqual({ sample: ['permissions'] });
    expect(out).toBe(readFileSync(join(here, 'golden/clients.json'), 'utf8'));
  });
  it('writes schemaVersion 1', () => {
    expect(JSON.parse(buildClients([])).schemaVersion).toBe(1);
  });
});

describe('permissions declarations (D-18, D-23)', () => {
  it('on-behalf-of-only-permissions: a sample route with acceptsOnBehalfOf makes loadDeclarations throw', () => {
    const sample = fixture('sample.json');
    const doc = JSON.parse(sample.text);
    doc.http.routes[0].acceptsOnBehalfOf = true;
    const text = JSON.stringify(doc);
    expect(() => loadDeclarations([{ ...sample, text }])).toThrow(DeclarationsError);
    expect(() => loadDeclarations([{ ...sample, text }])).toThrow(/service "sample" route GET \/v1\/examples\/\{id\}/);
  });
  it('on-behalf-of-permissions-allowed: the permissions fixture loads', () => {
    const [d] = loadDeclarations([fixture('permissions.json')]);
    expect(d!.http.routes.every((r) => r.acceptsOnBehalfOf === true)).toBe(true);
  });
  it('service-routes-not-served: permissions routes reach neither kong.yaml nor the routes part of clients.json', () => {
    const d = loadDeclarations([fixture('sample.json'), fixture('permissions.json')]);
    const kong = buildKong(d);
    const clients = JSON.parse(buildClients(d));
    for (const path of ['/v1/grants', '/v1/revokes']) {
      expect(kong).not.toContain(path);
      expect(Object.keys(clients.routes).some((k) => k.endsWith(` ${path}`))).toBe(false);
    }
  });
  it('calls-unknown-service-refused: calls naming a service with no declarations throws, naming it', () => {
    const sample = fixture('sample.json');
    const text = sample.text.replace('"calls": []', '"calls": ["ghost"]');
    expect(() => buildClients(loadDeclarations([{ ...sample, text }]))).toThrow(/"ghost"/);
  });
});
