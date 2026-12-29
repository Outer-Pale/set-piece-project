#!/usr/bin/env node
// Two-step sign-in on a real Keycloak that holds keycloak/realm.test.json (plan 3.6; docs/designs/org-admin.md, "Two-step
// sign-in"): when a session's tokens say it was used, and that no emailed link gets round it. Signs in as a browser would,
// as a person of its own whom it deletes at the end. Prints PASS or FAIL for each check; any FAIL makes the exit status
// non-zero. It prints no password, code or token.
//
// Usage: two-step-check.mjs <keycloak-url> <helper-origin> <admin-password-file> <client-secret-file> <this-host>
//   <this-host> is where Keycloak finds this machine: the check takes Keycloak's emails itself, on a port of its own.
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';

const [base, origin, adminFile, secretFile, here] = process.argv.slice(2);
if (!here) throw new Error('usage: two-step-check.mjs <keycloak-url> <helper-origin> <admin-password-file> <client-secret-file> <this-host>');
const CLIENT = 'setpiece-alpha-web';
const callback = `${origin}/auth/callback`;
const oidc = `${base}/realms/setpiece/protocol/openid-connect`;
const user = `two-step-${randomUUID()}`;
const email = `${user}@example.test`;
const password = () => randomBytes(18).toString('base64url');

let failed = false;
const check = (name, held, seen) => {
  if (held) console.log(`PASS ${name}`);
  else {
    failed = true;
    console.error(`FAIL ${name}: ${JSON.stringify(seen)}`);
  }
};

// --- a browser --------------------------------------------------------------------------------------------------------
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&#x3d;|&#61;/g, '=').replace(/&#39;/g, "'").replace(/&quot;/g, '"');

function browser() {
  const cookies = new Map();
  /** One request and Keycloak's redirects after it. Ends on a page, or on the app's callback, which isn't fetched. */
  async function go(url, form) {
    for (let next = url, body = form; ; body = undefined) {
      const res = await fetch(next, {
        method: body ? 'POST' : 'GET',
        redirect: 'manual',
        headers: { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
        ...(body ? { body: new URLSearchParams(body) } : {}),
      });
      for (const set of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(set);
        if (/max-age=0/i.test(set) || value === '') cookies.delete(name);
        else cookies.set(name, value);
      }
      const to = res.headers.get('location');
      if (to === null) return page(res.status, await res.text());
      next = new URL(to, next).href;
      if (next.startsWith(callback)) return { kind: 'app', query: new URL(next).searchParams };
    }
  }
  return { go };
}

function page(status, html) {
  const has = (id) => html.includes(`id="${id}"`);
  // The set-up page's code field is also called otp in places, so it goes first.
  const kind = has('kc-totp-settings-form')
    ? 'set-up'
    : has('kc-otp-login-form')
      ? 'code'
      : has('kc-passwd-update-form')
        ? 'new-password'
        : has('kc-form-login') && html.includes('name="password"')
          ? 'password'
          : has('kc-form-login')
            ? 'username'
            : has('kc-reset-password-form')
              ? 'reset'
              : 'other';
  const action = /<form[^>]*action="([^"]+)"/.exec(html)?.[1];
  return {
    kind,
    status,
    html,
    action: action && unescape(action),
    link: (pattern) => new RegExp(`href="([^"]*${pattern}[^"]*)"`).exec(html)?.[1].replace(/&amp;/g, '&'),
    field: (name) => {
      const input = new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html)?.[0] ?? '';
      return unescape(/value="([^"]*)"/.exec(input)?.[1] ?? '');
    },
  };
}

/** The code an app shows now, for the key as Keycloak's page has it: the bytes themselves. */
function codeFor(key) {
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac('sha1', key).update(count).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
const wrong = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

/** Starts a sign-in to the app, with more of the authorization request's own parameters. */
async function start(b, more = {}) {
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    client_id: CLIENT, response_type: 'code', scope: 'openid', redirect_uri: callback, state: 's',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...more,
  });
  return { verifier, at: await b.go(`${oidc}/auth?${query}`) };
}

/** Answers the username and password pages, and names every page it met. */
async function withPassword(b, at, pass, met = []) {
  while (at.kind === 'username' || at.kind === 'password') {
    met.push(at.kind);
    if (met.length > 3) break;
    at = await b.go(at.action, { username: user, password: pass, credentialId: '' });
  }
  return at;
}

const claims = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
async function tokens(form) {
  const res = await fetch(`${oidc}/token`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: CLIENT, client_secret: readFileSync(secretFile, 'utf8'), ...form }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`the token request answered ${res.status} ${body.error}`);
  const { acr, amr } = claims(body.access_token);
  const session = { acr, amr, twoStep: acr === '2' || (amr ?? []).includes('otp') };
  // Hidden, so that a failed check doesn't print it.
  return Object.defineProperty(session, 'refresh', { value: body.refresh_token });
}
const signedIn = ({ verifier }, at) => {
  if (at.kind !== 'app' || !at.query.get('code')) throw new Error(`not signed in: ${at.kind} ${at.query ?? ''}`);
  return tokens({ grant_type: 'authorization_code', code: at.query.get('code'), redirect_uri: callback, code_verifier: verifier });
};
const refreshed = (session) => tokens({ grant_type: 'refresh_token', refresh_token: session.refresh });

// --- a mailbox, and the operator -------------------------------------------------------------------------------------
const mail = [];
const mailbox = createServer((socket) => {
  let data = '';
  let reading = false;
  socket.write('220 check\r\n');
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    data += chunk;
    for (;;) {
      if (reading) {
        const end = data.indexOf('\r\n.\r\n');
        if (end < 0) return;
        mail.push(data.slice(0, end).replace(/=\r\n/g, '').replace(/=3D/g, '='));
        data = data.slice(end + 5);
        reading = false;
        socket.write('250 ok\r\n');
        continue;
      }
      const end = data.indexOf('\r\n');
      if (end < 0) return;
      const line = data.slice(0, end).toUpperCase();
      data = data.slice(end + 2);
      reading = line === 'DATA';
      socket.write(reading ? '354 go on\r\n' : line === 'QUIT' ? '221 bye\r\n' : '250 ok\r\n');
    }
  });
});
await new Promise((r) => mailbox.listen(0, '0.0.0.0', r));
async function newestLink() {
  for (let i = 0; i < 50 && mail.length === 0; i++) await new Promise((r) => setTimeout(r, 100));
  const link = /https?:\/\/[^\s"<>]+action-token[^\s"<>]+/.exec(mail.pop() ?? '')?.[0];
  mail.length = 0;
  if (!link) throw new Error('no email with a link arrived');
  return link;
}

async function api(method, path, body) {
  const login = await fetch(`${base}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username: 'admin', password: readFileSync(adminFile, 'utf8') }),
  });
  const res = await fetch(`${base}/admin/realms/setpiece${path}`, {
    method,
    headers: { authorization: `Bearer ${(await login.json()).access_token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${method} ${path} answered ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : undefined;
}

const realm = await api('GET', '');
// Keycloak takes the policy for codes only whole.
const otpPolicy = Object.fromEntries(Object.entries(realm).filter(([name]) => name.startsWith('otpPolicy')));
await api('PUT', '', {
  smtpServer: { host: here, port: String(mailbox.address().port), from: 'check@example.test', auth: 'false', ssl: 'false', starttls: 'false' },
  resetPasswordAllowed: true,
  ...otpPolicy,
  otpPolicyCodeReusable: true, // so the check needn't wait 30 s before each code
});
let pass = password();
await api('POST', '/users', {
  username: user, email, enabled: true, emailVerified: true, firstName: 'Two', lastName: 'Step',
  credentials: [{ type: 'password', value: pass, temporary: false }],
});
const id = (await api('GET', `/users?username=${user}&exact=true`))[0].id;
const apps = async () => (await api('GET', `/users/${id}/credentials`)).filter((c) => c.type === 'otp').map((c) => c.id);

/** Keycloak counts a sign-in's age in whole seconds, and takes one from the same second as new. */
const aMoment = () => new Promise((r) => setTimeout(r, 2000));

try {
  // Someone with no app signs in with a password alone, unless the app asks for two steps.
  const old = browser();
  let at = await start(old);
  const before = await signedIn(at, await withPassword(old, at.at, pass));
  await aMoment();
  at = await start(old);
  check('a browser that is already signed in is asked nothing for a plain sign-in', at.at.kind === 'app', at.at.kind);
  at = await start(old, { acr_values: '2' });
  check('a browser that is already signed in needs the password again to set an app up', at.at.kind === 'password', at.at.kind);
  check('a sign-in with a password alone does not count as two-step', !before.twoStep, before);
  at = await start(old, { kc_action: 'UPDATE_PASSWORD' });
  check('changing a password asks for the current one, however new the sign-in', at.at.kind === 'password', at.at.kind);
  const chosen = await withPassword(old, at.at, pass);
  check('and then for the new one', chosen.kind === 'new-password', chosen.kind);

  const b = browser();
  await start(b).then(async (s) => signedIn(s, await withPassword(b, s.at, pass)));
  at = await start(b, { acr_values: '2', prompt: 'login' });
  const met = [];
  let now = await withPassword(b, at.at, pass, met);
  check('asked for two steps, someone already signed in gives their password again', met.includes('password'), met);
  check('and with no app yet they are shown how to set one up', now.kind === 'set-up', now.kind);
  check("that page has Setpiece's words", now.html.includes('Set up two-step sign-in') && now.html.includes('Give this phone a name'));
  const key = now.field('totpSecret');
  const setUp = (code) => ({ totp: code, totpSecret: key, userLabel: '' });
  now = await b.go(now.action, setUp(wrong(codeFor(key))));
  check('a wrong code sets nothing up', now.kind === 'set-up' && (await apps()).length === 0, now.kind);
  now = await b.go(now.action, setUp(codeFor(key)));
  let session = await signedIn(at, now);
  check('setting it up counts as having used it', session.twoStep, session);
  session = await refreshed(session);
  check('it still counts after a refresh', session.twoStep, session);
  const [app] = await apps();

  await aMoment();
  at = await start(b);
  session = await signedIn(at, at.at);
  check('it still counts when the same browser signs in again without being asked anything', session.twoStep, session);
  check('a session from before does not count, even after a refresh', !(await refreshed(before)).twoStep);

  // From now on every sign-in asks for the code.
  const code = async (b, page) => b.go(page.action, { otp: codeFor(key), selectedCredentialId: '' });
  for (const [name, more] of [['a plain sign-in', {}], ['a sign-in that asks for two steps', { acr_values: '2', prompt: 'login' }]]) {
    const c = browser();
    at = await start(c, more);
    now = await withPassword(c, at.at, pass);
    check(`${name} asks someone with an app for its code`, now.kind === 'code', now.kind);
    now = await code(c, now);
    check(`${name} asks for it once`, now.kind === 'app', now.kind);
    session = await refreshed(await signedIn(at, now));
    check(`${name} with the code counts as two-step`, session.twoStep, session);
  }

  // Neither the password alone nor a session from before there was an app opens a way to add or remove one.
  for (const [name, c] of [['the password alone', browser()], ['a session from before', old]]) {
    at = await start(c, { kc_action: 'CONFIGURE_TOTP' });
    now = await withPassword(c, at.at, pass);
    check(`with ${name}, adding another app asks for the code first`, now.kind === 'code', now.kind);
  }
  at = await start(old, { kc_action: `delete_credential:${app}` });
  check('nobody can remove an app from the browser', at.at.kind === 'app' && at.at.query.get('kc_action_status') === 'error', at.at.kind);
  at = await start(old, { kc_action: 'UPDATE_PROFILE' });
  check('nobody can change their own name or email address', at.at.kind === 'app' && at.at.query.get('kc_action_status') === 'error', at.at.kind);
  check('the person still has their one app', JSON.stringify(await apps()) === JSON.stringify([app]), await apps());

  // "Forgotten your password?": the emailed link, opened by someone who has the mailbox and no phone.
  const forgot = async () => {
    const c = browser();
    at = await start(c);
    now = at.at.kind === 'password' ? at.at : await c.go(at.at.action, { username: user });
    now = await c.go(new URL(now.link('reset-credentials'), base).href);
    now = await c.go(now.action, { username: user });
    return newestLink();
  };
  const thief = browser();
  now = await thief.go(await forgot());
  check('the link in a reset email asks for the code', now.kind === 'code', now.kind);
  now = await thief.go(now.action, { otp: wrong(codeFor(key)), selectedCredentialId: '' });
  check('and a wrong one goes no further', now.kind === 'code', now.kind);
  check("the code page has Setpiece's words", now.html.includes('Code from the app on your phone') && unescape(now.html).includes("That code isn't right."));
  await new Promise((r) => setTimeout(r, 1100)); // two wrong codes within a second lock the account

  const owner = browser();
  now = await owner.go(await forgot());
  now = await code(owner, now);
  check('with the right code it asks for a new password', now.kind === 'new-password', now.kind);
  pass = password();
  now = await owner.go(now.action, { 'password-new': pass, 'password-confirm': pass });
  check('a reset leaves the app as it was', JSON.stringify(await apps()) === JSON.stringify([app]), await apps());
  const after = browser();
  at = await start(after);
  now = await withPassword(after, at.at, pass);
  check('and the new password still needs the code', now.kind === 'code', now.kind);

  // The reset an admin sends (plan 3.5) changes the password without asking, and signs nobody in.
  await api('PUT', `/users/${id}/execute-actions-email?lifespan=1800&client_id=${CLIENT}`, ['UPDATE_PASSWORD']);
  const sent = browser();
  now = await sent.go(await newestLink());
  if (now.kind === 'other') now = await sent.go(new URL(now.link('action-token') ?? now.link('login-actions'), base).href);
  check("an admin's reset link asks for a new password", now.kind === 'new-password', now.kind);
  pass = password();
  now = await sent.go(now.action, { 'password-new': pass, 'password-confirm': pass });
  at = await start(sent);
  now = await withPassword(sent, at.at, pass, met.splice(0) && met);
  check("after an admin's reset they still sign in with the password and the code", now.kind === 'code' && met.includes('password'), { kind: now.kind, met });
  check("an admin's reset leaves the app as it was", JSON.stringify(await apps()) === JSON.stringify([app]), await apps());

  // A lost phone: the operator removes the app (docs/coolify.md, "A lost phone"), and the next sign-in that needs one sets up another.
  await api('DELETE', `/users/${id}/credentials/${app}`);
  const again = browser();
  at = await start(again, { acr_values: '2', prompt: 'login' });
  now = await withPassword(again, at.at, pass);
  check('once the operator removes a lost app, they set up another', now.kind === 'set-up', now.kind);
} finally {
  await api('DELETE', `/users/${id}`);
  await api('PUT', '', { smtpServer: realm.smtpServer, resetPasswordAllowed: realm.resetPasswordAllowed, ...otpPolicy });
  mailbox.close();
}
process.exit(failed ? 1 : 0);
