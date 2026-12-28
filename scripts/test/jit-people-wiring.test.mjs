// JiT (plan 2.3; ADR 0014, note of 25 Dec 2026): in the committed files the people service is the only one besides
// edge-auth that joins Keycloak's network, it alone holds its Keycloak login, its only other secrets are its database
// password and the two for permissions (plan 3.1), it does not wait
// for Keycloak, and Coolify's file runs it the same way, on an image pinned by digest (plan 2.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/** The text of each service of a generated Compose file, by name. */
function services(file) {
  const blocks = new Map();
  let section = null;
  let name = null;
  for (const line of read(file).split('\n')) {
    const top = /^([A-Za-z_][\w-]*):/.exec(line);
    if (top) {
      section = top[1];
      name = null;
    }
    if (section !== 'services') continue;
    const service = /^ {2}([a-z0-9][a-z0-9-]*):\s*$/.exec(line);
    if (service) blocks.set((name = service[1]), '');
    else if (name) blocks.set(name, `${blocks.get(name)}${line}\n`);
  }
  return blocks;
}
/** The names in a list or map directly under `key` of a service. */
function under(block, key) {
  const body = new RegExp(`^ {4}${key}:\\n((?: {6}.*\\n)+)`, 'm').exec(block)?.[1] ?? '';
  return [...body.matchAll(/^ {6}(?:- )?(?:source: )?([\w.-]+):?\s*$/gm)].map((m) => m[1]);
}

const skip = existsSync(join(root, 'contracts/people/declarations.json')) ? false : 'there is no people service';

test('jit-people-wiring: Keycloak is within reach of edge-auth and people only, on Coolify too', { skip }, () => {
  const generated = services('compose.services.yaml');
  const onIdp = [...generated].filter(([, block]) => under(block, 'networks').includes('idp')).map(([name]) => name);
  assert.deepEqual(onIdp.sort(), ['edge-auth', 'people']);
  const coolify = services('compose.coolify.yaml');
  for (const [file, blocks] of [['compose.services.yaml', generated], ['compose.coolify.yaml', coolify]]) checkPeople(file, blocks);
  assert.match(coolify.get('people'), /^ {4}image: \$\{IMAGE_PEOPLE:-ghcr\.io\/outer-pale\/people@sha256:[0-9a-f]{64}\}$/m);
});

function checkPeople(file, blocks) {
  const people = blocks.get('people');
  assert.ok(people, `${file} has no people service`);
  assert.deepEqual(under(people, 'networks').sort(), ['idp', 'services']);
  assert.deepEqual(under(people, 'secrets'), ['keycloak_people_secret', 'people_app', 'openfga-key', 'client-people']);
  assert.doesNotMatch(people, /^ {4}ports:/m, 'people is published on the host');
  assert.deepEqual(under(people, 'depends_on').filter((n) => n.startsWith('keycloak')), [], 'people waits for Keycloak');
  // keycloak-init gives the login's secret to Keycloak.
  for (const [name, block] of blocks) {
    if (name !== 'people' && name !== 'keycloak-init') assert.ok(!block.includes('keycloak_people_secret'), `${name} holds the people service's Keycloak login in ${file}`);
  }
}
