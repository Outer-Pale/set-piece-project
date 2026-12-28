// JiT (OUT-198): the committed OpenFGA files fga-init loads must agree with each service's own model and declarations.
// fga/modules/<svc>.fga is a byte copy of the service's declared model module and fga/fga.mod lists exactly base.fga and
// those copies; every service's test stand-in of the base module equals fga/base.fga (Pitfall 10), including services
// that do not declare authz themselves; the types a module defines are the ones platform/index.json says it owns and
// start with its underscore name (D-20); and fga/model.json carries, for each owned type, exactly the relations the
// service declares in authz.relations (start-up stops when they differ, so a drift here stops sample on the host).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const definedTypes = (fga) => [...fga.matchAll(/^type\s+([A-Za-z0-9_]+)\s*$/gm)].map((m) => m[1]).sort();

test('fga-committed-model: module copies, fga.mod, stand-in bases, owned types and declared relations agree', () => {
  const decls = readdirSync(join(root, 'contracts'))
    .map((d) => join('contracts', d, 'declarations.json'))
    .filter((p) => existsSync(join(root, p)))
    .map(json);
  const authz = decls.filter((d) => d.authz !== undefined).sort((a, b) => (a.service.name < b.service.name ? -1 : 1));
  assert.ok(authz.some((d) => d.service.name === 'sample'), 'sample does not declare authz');

  const base = read('fga/base.fga');
  const baseTypes = definedTypes(base);
  for (const t of ['tenant', 'user']) assert.ok(baseTypes.includes(t), `fga/base.fga does not define ${t}`);

  // Every service's stand-in base module is the platform's base module, byte for byte.
  for (const svc of readdirSync(join(root, 'services'))) {
    const standIn = join('services', svc, 'test', 'authz', 'base.fga');
    if (existsSync(join(root, standIn))) assert.equal(read(standIn), base, `${standIn} differs from fga/base.fga`);
  }

  // fga.mod lists base.fga and one copy per authz service, nothing else.
  const listed = [...read('fga/fga.mod').matchAll(/^\s*-\s*(\S+)\s*$/gm)].map((m) => m[1]);
  assert.deepEqual(listed, ['base.fga', ...authz.map((d) => `modules/${d.service.name}.fga`)]);
  for (const f of listed) assert.ok(existsSync(join(root, 'fga', f)), `fga/fga.mod lists ${f}, which does not exist`);

  const index = json('platform/index.json');
  const model = json('fga/model.json');
  const modelTypes = new Map(model.type_definitions.map((t) => [t.type, t]));
  const allTypes = [...baseTypes];

  for (const d of authz) {
    const svc = d.service.name;
    const own = read(join('services', svc, d.authz.model));
    assert.equal(read(join('fga', 'modules', `${svc}.fga`)), own, `fga/modules/${svc}.fga is not a copy of services/${svc}/${d.authz.model}`);

    const types = definedTypes(own);
    // The organisation is the base module's, and people owns it (plan 3.1).
    const ofBase = svc === 'people' ? ['tenant'] : [];
    assert.deepEqual([...(index.ownedTypes[svc] ?? [])].sort(), [...types, ...ofBase].sort(), `platform/index.json ownedTypes.${svc} differs from its module`);
    const prefix = `${svc.replaceAll('-', '_')}_`;
    for (const t of types) assert.ok(t.startsWith(prefix), `${svc} defines ${t}, which does not start with ${prefix}`);
    allTypes.push(...types);
    for (const { type, relation } of d.authz.relations) {
      assert.ok(modelTypes.get(type)?.relations?.[relation], `${svc} declares ${type}#${relation}, which fga/model.json does not have`);
    }

    for (const t of types) {
      const def = modelTypes.get(t);
      assert.ok(def, `fga/model.json has no type ${t}`);
      assert.equal(def.metadata?.module, svc, `fga/model.json credits ${t} to module ${def.metadata?.module}`);
      const declared = d.authz.relations.filter((r) => r.type === t).map((r) => r.relation).sort();
      assert.deepEqual(Object.keys(def.relations ?? {}).sort(), declared, `${svc}'s declared relations on ${t} differ from fga/model.json`);
    }
  }

  // No type is defined twice, and the model has exactly the base and module types.
  assert.equal(new Set(allTypes).size, allTypes.length, `a type is defined twice: ${allTypes.join(', ')}`);
  assert.deepEqual([...modelTypes.keys()].sort(), [...allTypes].sort());
  // Owned types name only authz services.
  for (const owner of Object.keys(index.ownedTypes)) assert.ok(authz.some((d) => d.service.name === owner), `${owner} owns types but declares no authz`);
});
