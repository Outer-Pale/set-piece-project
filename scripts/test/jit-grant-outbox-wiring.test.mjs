// JiT (OUT-198): "when the direct grant call fails the grant still arrives through the outbox". That path crosses five
// committed files and one function: the owner service's connector must let cmd.permissions through and stamp ce_source
// with the service's name; kafka/init.sh must create cmd.permissions and let svc-permissions read it under its
// subscriber's group; platform/index.json must list the owner as a sender to permissions; and permissions' ownership check
// (services/permissions/src/ownership.ts), fed the stamped ce_source and the committed index, must accept the owner's own
// type and refuse others. Each piece has its own unit test; none checks that they agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const json = (p) => JSON.parse(read(p));

function declarations() {
  return readdirSync(join(root, 'contracts'))
    .map((d) => join('contracts', d, 'declarations.json'))
    .filter((p) => existsSync(join(root, p)))
    .map(json);
}

test('grant-outbox-wiring: every service owning OpenFGA types can send a grant command that permissions accepts', async () => {
  const { ownsType } = await import(pathToFileURL(join(root, 'services/permissions/src/ownership.ts')).href);
  const index = json('platform/index.json');
  const decls = declarations();
  const permissions = decls.find((d) => d.service.name === 'permissions');
  assert.ok(permissions, 'contracts/permissions/declarations.json is missing');
  const kafkaInit = read('kafka/init.sh');

  const owners = Object.keys(index.ownedTypes ?? {});
  assert.ok(owners.includes('sample'), `sample owns no type in platform/index.json: ${JSON.stringify(index.ownedTypes)}`);
  // Every service that declares authz owns at least one type, and is an owner.
  for (const d of decls.filter((x) => x.authz !== undefined)) {
    assert.ok(owners.includes(d.service.name), `${d.service.name} declares authz but owns no type in platform/index.json`);
  }

  // permissions consumes cmd.permissions with the grant command type.
  const sub = (permissions.events?.subscriptions ?? []).find((s) => s.topic === 'cmd.permissions');
  assert.ok(sub, 'permissions does not subscribe to cmd.permissions');
  assert.ok(sub.types.includes('permissions.grant.v1'));
  assert.match(kafkaInit, /^topic cmd\.permissions\s/m, 'kafka/init.sh does not create cmd.permissions');
  assert.match(
    kafkaInit,
    /--allow-principal User:svc-permissions --operation Read --operation Describe --topic cmd\.permissions\b/,
    'svc-permissions cannot read cmd.permissions',
  );
  const group = /--allow-principal User:svc-permissions --operation Read --group (\S+) --resource-pattern-type prefixed/.exec(kafkaInit);
  assert.ok(group, 'svc-permissions has no consumer group ACL');
  assert.ok(sub.subscriber.startsWith(group[1]), `subscriber ${sub.subscriber} is outside svc-permissions' group prefix ${group[1]}`);

  for (const owner of owners) {
    const d = decls.find((x) => x.service.name === owner);
    assert.ok(d, `${owner} owns types but has no declarations`);
    assert.ok((d.events?.commandTargets ?? []).includes('permissions'), `${owner} cannot send grant commands to permissions`);
    assert.ok((permissions.events?.acceptsCommandsFrom ?? []).includes(owner), `permissions does not accept commands from ${owner}`);
    assert.ok((index.senders?.permissions ?? []).includes(owner), `platform/index.json senders.permissions lacks ${owner}`);

    const connector = json(`connect/${owner}.json`);
    assert.ok(new RegExp(connector['predicates.isMine.pattern']).test('cmd.permissions'), `${owner}'s connector drops cmd.permissions`);
    const source = connector['transforms.source.value.literal'];
    assert.equal(source, owner, `${owner}'s connector stamps ce_source "${source}"`);

    // permissions' check, fed exactly what arrives on the record, accepts the owner's own types...
    for (const type of index.ownedTypes[owner]) {
      assert.equal(ownsType(index, source, `${type}:0b6f2f0e-6c1d-4b8e-9a51-3c7e5d2a9f40`), true, `${source} is refused its own ${type}`);
    }
    // ...and nobody else's, nor the base types.
    for (const [other, types] of Object.entries(index.ownedTypes)) {
      if (other === owner) continue;
      for (const type of types) assert.equal(ownsType(index, source, `${type}:1`), false, `${source} may grant on ${other}'s ${type}`);
    }
    // The one exception is the organisation, which is people's (plan 3.1).
    for (const base of ['tenant', 'user', 'app', 'floor']) {
      assert.equal(ownsType(index, source, `${base}:1`), base === 'tenant' && source === 'people', `${source} on ${base}`);
    }
  }

  // Services that own nothing (permissions itself, sample-sink, edge-auth) may grant on nothing.
  for (const d of decls) {
    if (owners.includes(d.service.name)) continue;
    for (const types of Object.values(index.ownedTypes)) {
      for (const type of types) assert.equal(ownsType(index, d.service.name, `${type}:1`), false, `${d.service.name} may grant on ${type}`);
    }
  }
});
