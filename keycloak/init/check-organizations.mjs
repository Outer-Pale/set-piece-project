// Post-import check for keycloak-config-cli (plan 02-05, REQ-5.3, Pitfall 1): every organization in
// deploy/tenants.yaml must exist in the realm with its tenant_id attribute set to exactly [id].
// keycloak-config-cli can drop `organizations` with only a debug line, so this fails loudly instead.
// Node, not bash and jq: neither the keycloak-config-cli image nor Phase 1's node image has jq (plan 02-21).
//
// Usage: node check-organizations.mjs <keycloak-base-url> <tenants.yaml>
// Env:   KEYCLOAK_ADMIN_USER (default admin), KEYCLOAK_ADMIN_PASSWORD_FILE (required), KEYCLOAK_REALM (default setpiece)
import { readFileSync } from 'node:fs';

const [base, tenantsFile] = process.argv.slice(2);
if (!base || !tenantsFile) {
  console.error('usage: check-organizations.mjs <keycloak-base-url> <tenants.yaml>');
  process.exit(2);
}
const realm = process.env.KEYCLOAK_REALM ?? 'setpiece';
const admin = process.env.KEYCLOAK_ADMIN_USER ?? 'admin';
const pwfile = process.env.KEYCLOAK_ADMIN_PASSWORD_FILE;
if (!pwfile) {
  console.error('KEYCLOAK_ADMIN_PASSWORD_FILE is required');
  process.exit(2);
}

// deploy/tenants.yaml has one "- alias:" line and one "id:" line per tenant; no YAML parser needed.
const pairs = [];
let alias;
for (const line of readFileSync(tenantsFile, 'utf8').split('\n')) {
  const a = line.match(/^\s*-?\s*alias:\s*(.*)$/);
  if (a) alias = a[1].trim();
  const i = line.match(/^\s*id:\s*(.*)$/);
  if (i) pairs.push([alias, i[1].trim()]);
}
if (pairs.length === 0) {
  console.error(`FAIL: no tenants found in ${tenantsFile}`);
  process.exit(1);
}

async function json(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${url}: HTTP ${res.status}`);
  return res.json();
}

const { access_token: token } = await json(`${base}/realms/master/protocol/openid-connect/token`, {
  method: 'POST',
  body: new URLSearchParams({ username: admin, password: readFileSync(pwfile, 'utf8'), grant_type: 'password', client_id: 'admin-cli' }),
});
const orgs = await json(`${base}/admin/realms/${realm}/organizations?briefRepresentation=false&max=1000`, {
  headers: { Authorization: `Bearer ${token}` },
});

let status = 0;
for (const [a, id] of pairs) {
  const tid = orgs.find((o) => o.alias === a)?.attributes?.tenant_id;
  if (Array.isArray(tid) && tid.length === 1 && tid[0] === id) {
    console.log(`present: organization ${a} with tenant_id ${id}`);
  } else {
    console.error(`MISSING: organization ${a}, or its tenant_id is not exactly [${id}]`);
    status = 1;
  }
}
process.exit(status);
