// JiT (OUT-198): routes a service calls with a service-context token (permissions' POST /v1/grants and /v1/revokes, which
// take onBehalfOf, and edge-auth's POST /v1/service-tokens) are reached on the services network only, never through Kong.
// If the committed kong/kong.yaml or edge-auth/clients.json routed one of them, a person on the internet could write
// relationships or try client secrets. Checked against every declared route, so a new service-only route is covered too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/** Every `paths:` item in kong/kong.yaml, as a matcher of a concrete request path. */
function kongMatchers() {
  const lines = read('kong/kong.yaml').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)paths:\s*$/.exec(lines[i]);
    if (!m) continue;
    // The catch-all route (skeleton review L4) has no service: request-termination answers 404 before any upstream.
    if (/^\s*- name: no-route-matched\s*$/.test(lines[i - 1])) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const item = /^(\s*)- (.+?)\s*$/.exec(lines[j]);
      if (!item || item[1].length < m[1].length) break;
      const p = item[2].replace(/^["']|["']$/g, '');
      out.push(
        p.startsWith('~')
          ? { path: p, matches: (x) => new RegExp(`^${p.slice(1)}`).test(x) }
          : { path: p, matches: (x) => x.startsWith(p) },
      );
    }
  }
  return out;
}

const concrete = (template) => template.replace(/\{[^}]+\}/g, '0b6f2f0e-6c1d-4b8e-9a51-3c7e5d2a9f40');

function declaredRoutes() {
  const out = [];
  for (const dir of readdirSync(join(root, 'contracts'))) {
    const file = join('contracts', dir, 'declarations.json');
    if (!existsSync(join(root, file))) continue;
    const d = JSON.parse(read(file));
    for (const r of d.http?.routes ?? []) out.push({ service: d.service.name, ...r });
  }
  return out;
}

test('kong-service-only-routes: no service-only or onBehalfOf route is reachable through Kong or listed in clients.json', () => {
  const matchers = kongMatchers();
  const routes = declaredRoutes();
  const clientRoutes = JSON.parse(read('edge-auth/clients.json')).routes;

  // The parse is not vacuous: a person route of sample is served by Kong.
  assert.ok(matchers.some((m) => m.matches('/v1/examples')), 'kong.yaml has no matcher for /v1/examples; the path parse is broken');

  const serviceOnly = routes.filter((r) => r.callers === 'service' || r.acceptsOnBehalfOf === true);
  const names = serviceOnly.map((r) => `${r.service} ${r.method} ${r.path}`);
  for (const want of ['permissions GET /v1/grants', 'permissions POST /v1/grants', 'permissions POST /v1/revokes', 'edge-auth POST /v1/service-tokens']) {
    assert.ok(names.includes(want), `${want} is not declared as a service-only route: ${names.join(', ')}`);
  }

  for (const r of serviceOnly) {
    const path = concrete(r.path);
    const hit = matchers.filter((m) => m.matches(path)).map((m) => m.path);
    assert.deepEqual(hit, [], `${r.service} ${r.method} ${r.path} is reachable through Kong by ${hit.join(', ')}`);
    assert.equal(Object.hasOwn(clientRoutes, `${r.method} ${r.path}`), false, `${r.method} ${r.path} is in edge-auth/clients.json routes`);
  }

  // people: whether a person is active is for services only, so the loop above covered it.
  assert.ok(names.includes('people GET /v1/people/{id}/active'), 'the people active check is not declared service-only');

  // Kong has no upstream for permissions at all: it is reached on the services network only.
  assert.doesNotMatch(read('kong/kong.yaml'), /^\s*host:\s*permissions\s*$/m);
});
