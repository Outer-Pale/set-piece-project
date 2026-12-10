#!/usr/bin/env node
// The D-16 contract check (P-12): Setpiece's contracts/permissions carries the wire schemas chassis-authz sends to
// permissions, and they must equal the copy in the installed chassis-authz.
//   node scripts/authz-contract-check.mjs [--installed <dir>] [--contract <dir>]
// The two request bodies (bodies/grants.v1.json, bodies/revokes.v1.json) are compared byte for byte. The grant command
// is compared byte for byte with the installed copy written the way `chassis declarations export` writes a schema
// (sorted keys, two-space indent, trailing newline), because services.yml requires contracts/permissions/schemas to be
// exactly that export. Prints AUTHZ-CONTRACT-OK and exits 0, or names each differing or missing file and exits 1.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    installed: { type: 'string', default: 'services/permissions/node_modules/@outer-pale/chassis-authz/schemas' },
    contract: { type: 'string', default: 'contracts/permissions' },
  },
});

/** Object keys sorted at every depth, as chassis-core's export does; arrays keep their order. */
function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortKeys(v)]),
    );
  }
  return value;
}
const exported = (text) => `${JSON.stringify(sortKeys(JSON.parse(text)), null, 2)}\n`;
const asIs = (text) => text;

// [name, path under the installed schemas folder, path under contracts/permissions, how the installed text is written]
const files = [
  ['permissions.grant.v1/1.json', 'permissions.grant.v1/1.json', 'schemas/permissions.grant.v1/1.json', exported],
  ['bodies/grants.v1.json', 'bodies/grants.v1.json', 'bodies/grants.v1.json', asIs],
  ['bodies/revokes.v1.json', 'bodies/revokes.v1.json', 'bodies/revokes.v1.json', asIs],
];

const problems = [];
for (const [name, installedRel, contractRel, render] of files) {
  const installed = join(values.installed, installedRel);
  const contract = join(values.contract, contractRel);
  const missing = [installed, contract].filter((p) => !existsSync(p));
  if (missing.length > 0) {
    for (const p of missing) problems.push(`${name}: missing ${p}`);
    continue;
  }
  let want;
  try {
    want = render(readFileSync(installed, 'utf8'));
  } catch (err) {
    problems.push(`${name}: the installed copy is not JSON (${err.message})`);
    continue;
  }
  if (!readFileSync(contract).equals(Buffer.from(want, 'utf8'))) {
    problems.push(`${name}: ${contract} differs from the installed chassis-authz copy ${installed}`);
  }
}

if (problems.length > 0) {
  for (const p of problems) console.error(`authz-contract-check: ${p}`);
  process.exit(1);
}
console.log('AUTHZ-CONTRACT-OK');
