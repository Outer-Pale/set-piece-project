// The forgotten-password form through a real Kong on the committed kong/kong.yaml (plan 1.5, lua/even-reset.lua), with a
// stand-in Keycloak that records what reaches it. Kong makes that one call itself, so these compare it with a request Kong
// proxies in the ordinary way. Needs Docker; skipped without it. Run by the kong workflow, with node --test.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const ACTIONS = '/realms/setpiece/login-actions';
const RESET = `${ACTIONS}/reset-credentials`;
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
const net = `jit-even-reset-${process.pid}`;
const skip = spawnSync('docker', ['info']).status === 0 ? false : 'needs Docker';

/** The stand-in Keycloak. The query says how to answer: wait=<ms>, reply=redirect|gzip|drop. GET /_log lists the requests. */
function standIn() {
  const { createServer } = require('node:http');
  const { gzipSync } = require('node:zlib');
  const log = [];
  createServer((req, res) => {
    if (req.url === '/_log') return res.end(JSON.stringify(log));
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      log.push({ method: req.method, url: req.url, raw: req.rawHeaders, body: Buffer.concat(chunks).toString('latin1') });
      const q = new URLSearchParams(req.url.split('?')[1]);
      setTimeout(() => {
        const reply = q.get('reply');
        if (reply === 'drop') return req.socket.destroy();
        const cookies = ['KC_RESTART=; Path=/; Max-Age=0', 'AUTH_SESSION_ID=s1; Path=/; HttpOnly'];
        if (reply === 'redirect') {
          res.writeHead(302, { location: 'https://alpha.example/cb?a=b%2Bc&d=e', 'set-cookie': cookies, 'cache-control': 'no-store', 'content-length': '0' });
          return res.end();
        }
        if (reply === 'gzip') {
          res.writeHead(400, { 'content-type': 'text/html;charset=utf-8', 'content-encoding': 'gzip', 'set-cookie': cookies, 'content-security-policy': "frame-src 'self'" });
          const page = gzipSync('<p>caf\u00e9</p>'.repeat(2000));
          res.write(page.subarray(0, 50)); // no content-length: sent in chunks
          return res.end(page.subarray(50));
        }
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('ok');
      }, Number(q.get('wait') ?? 0));
    });
  }).listen(8080);
}

function docker(...args) {
  const r = spawnSync('docker', args, { encoding: 'utf8' });
  assert.equal(r.status, 0, `docker ${args[0]}: ${r.stderr}`);
  return r.stdout.trim();
}
const published = (name, port) => Number(docker('port', name, String(port)).split('\n')[0].split(':').pop());

let kongPort, keycloakPort;

function send(port, method, path, { headers = {}, body } = {}) {
  return new Promise((done, failed) => {
    const start = performance.now();
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', failed);
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), seconds: (performance.now() - start) / 1000 }));
    });
    req.on('error', failed);
    req.end(body);
  });
}
const viaKong = (method, path, options) => send(kongPort, method, path, options);
const received = async () => JSON.parse((await send(keycloakPort, 'GET', '/_log')).body.toString());
const post = (path, headers = {}) => viaKong('POST', path, { headers: { ...FORM, ...headers }, body: 'username=a%2Bb+c&x=' });

function cleanup() {
  spawnSync('docker', ['rm', '-f', `${net}-kong`, `${net}-up`]);
  spawnSync('docker', ['network', 'rm', net]);
}

before(async () => {
  if (skip) return;
  const base = readFileSync(join(ROOT, 'compose.base.yaml'), 'utf8');
  const image = (name) => {
    const found = new RegExp(`(?:[\\w./-]*/)?\\b${name}(?::[\\w.-]+)?@sha256:[0-9a-f]{64}`).exec(base);
    assert.ok(found, `compose.base.yaml pins no ${name} image`);
    return found[0];
  };
  docker('network', 'create', net);
  docker('run', '-d', '--name', `${net}-up`, '--network', net, '--network-alias', 'keycloak', '-p', '127.0.0.1::8080',
    '--entrypoint', 'node', image('node'), '--input-type=commonjs', '-e', `(${standIn})()`);
  docker('run', '-d', '--name', `${net}-kong`, '--network', net, '-p', '127.0.0.1::8000',
    '-v', `${join(ROOT, 'kong/kong.yaml')}:/etc/kong/kong.yaml:ro`,
    '-e', 'KONG_DATABASE=off', '-e', 'KONG_DECLARATIVE_CONFIG=/etc/kong/kong.yaml', '-e', 'KONG_ADMIN_LISTEN=off',
    '-e', 'KONG_PROXY_LISTEN=0.0.0.0:8000', '-e', 'KONG_NGINX_WORKER_PROCESSES=1',
    '-e', 'KONG_UNTRUSTED_LUA=sandbox', '-e', 'KONG_UNTRUSTED_LUA_SANDBOX_REQUIRES=resty.http', image('kong'));
  keycloakPort = published(`${net}-up`, 8080);
  kongPort = published(`${net}-kong`, 8000);
  for (let i = 0; i < 120; i++) {
    const r = await viaKong('GET', `${ACTIONS}/authenticate`).catch(() => undefined);
    if (r?.status === 200) return;
    await sleep(500);
  }
  assert.fail(`Kong never reached the stand-in Keycloak:\n${spawnSync('docker', ['logs', '--tail', '30', `${net}-kong`], { encoding: 'utf8' }).stderr}`);
});
after(() => { if (!skip) cleanup(); });

test('jit-even-reset-injection: an encoded line break in the path never becomes a header or a second request', { skip }, async () => {
  const seen = (await received()).length;
  await post(`${RESET}%20HTTP/1.1%0D%0AX-Injected:%20yes%0D%0AX-Rest:%20a?tab_id=t`).catch(() => undefined);
  // Refusing it is fine too; what does arrive must be one request for the path as it was sent.
  const arrived = (await received()).slice(seen);
  assert.ok(arrived.length <= 1, `Keycloak got ${arrived.length} requests for one`);
  for (const r of arrived) {
    assert.ok(!r.raw.some((h) => h.toLowerCase() === 'x-injected'), `the path put a header into Keycloak's request: ${JSON.stringify(r)}`);
    assert.match(r.url, /reset-credentials%20HTTP\/1\.1%0D%0A/i);
  }
});

test('jit-even-reset-same-request: Keycloak gets the reset as it gets any other login-actions form', { skip }, async () => {
  const headers = {
    Cookie: 'AUTH_SESSION_ID=s1; KC_RESTART=r', 'User-Agent': 'jit', Origin: 'null', 'Accept-Language': 'de', 'X-Twice': ['1', '2'], 'X-Empty': '',
    'X-Forwarded-For': '1.2.3.4', 'X-Real-IP': '1.2.3.4', 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'gopher',
    'X-Forwarded-Port': '1', 'X-Forwarded-Prefix': '/evil',
  };
  const query = 'session_code=a%2Bb%2F&execution=e-1&client_data=eyJ%3D&tab_id=t';
  const get = async (path) => {
    const seen = (await received()).length;
    assert.equal((await post(`${path}?${query}`, headers)).status, 200);
    const arrived = (await received()).slice(seen);
    assert.equal(arrived.length, 1);
    const [{ method, url, raw, body }] = arrived;
    // Per connection, per call or naming the path itself.
    const differ = ['connection', 'host', 'via', 'content-length', 'x-kong-request-id', 'x-forwarded-path'];
    const named = {};
    for (let i = 0; i < raw.length; i += 2) {
      const name = raw[i].toLowerCase();
      if (!differ.includes(name)) (named[name] ??= []).push(raw[i + 1]);
    }
    assert.equal(url.split('?')[0], path);
    return { method, query: url.split('?')[1], body, headers: named };
  };
  assert.deepEqual(await get(RESET), await get(`${ACTIONS}/authenticate`));
});

test('jit-even-reset-even: a slow email and no email are answered at the same moment', { skip }, async () => {
  const [none, sent] = await Promise.all([post(`${RESET}?wait=0`), post(`${RESET}?wait=3000`)]);
  for (const r of [none, sent]) {
    assert.equal(r.status, 200);
    assert.ok(r.seconds > 3.9 && r.seconds < 5, `answered after ${r.seconds} s`);
  }
  assert.ok(Math.abs(none.seconds - sent.seconds) < 0.5, `${none.seconds} s against ${sent.seconds} s`);
});

test('jit-even-reset-broken: a call Keycloak drops is a 503 Problem, no sooner than any other answer', { skip }, async () => {
  const r = await post(`${RESET}?reply=drop`);
  assert.equal(r.status, 503);
  assert.match(r.headers['content-type'], /^application\/problem\+json/);
  const problem = JSON.parse(r.body.toString());
  assert.equal(problem.status, 503);
  assert.equal(problem.retryable, true);
  assert.ok(r.seconds > 3.9 && r.seconds < 5, `answered after ${r.seconds} s`);
});

test('jit-even-reset-answer: the browser gets a redirect, and a compressed error page, whole', { skip }, async () => {
  for (const reply of ['redirect', 'gzip']) {
    const [reset, plain] = await Promise.all([post(`${RESET}?reply=${reply}`), post(`${ACTIONS}/authenticate?reply=${reply}`)]);
    assert.equal(reset.status, reply === 'redirect' ? 302 : 400);
    assert.equal(reset.status, plain.status);
    for (const name of ['location', 'set-cookie', 'cache-control', 'content-type', 'content-encoding', 'content-security-policy']) {
      assert.deepEqual(reset.headers[name], plain.headers[name], `${reply}: ${name}`);
    }
    assert.equal(reset.headers['set-cookie'].length, 2);
    assert.deepEqual(reset.body, plain.body, reply);
    if (reply === 'gzip') assert.equal(gunzipSync(reset.body).toString(), '<p>caf\u00e9</p>'.repeat(2000));
  }
});

test('jit-even-reset-others: signing in, other actions and opening the form are not held', { skip }, async () => {
  for (const [method, path] of [
    ['POST', `${ACTIONS}/authenticate?client_data=/reset-credentials`],
    ['POST', `${ACTIONS}/required-action?execution=UPDATE_PASSWORD`],
    ['GET', `${ACTIONS}/action-token?key=k`],
    ['GET', `${RESET}?tab_id=t`],
  ]) {
    const r = method === 'POST' ? await post(path) : await viaKong('GET', path);
    assert.equal(r.status, 200, `${method} ${path}`);
    assert.ok(r.seconds < 2, `${method} ${path} waited ${r.seconds} s`);
  }
});

// Last, because it uses up this address's resets. Kong runs one worker here.
test('of a burst of resets at one moment, however the path is spelt, five reach Keycloak, and the address then gets 429', { skip }, async () => {
  // Kong counts by the clock minute, and the burst's answers take 4 s: start where both fit in one.
  while (new Date().getSeconds() > 45) await sleep(500);
  const seen = (await received()).length;
  const spellings = [RESET, RESET.replace('reset', '%72eset'), RESET.replace('/reset', '/./reset'), RESET.replace('/reset', '//reset')];
  await Promise.all(Array.from({ length: 40 }, (_, i) => post(spellings[i % spellings.length])));
  const arrived = (await received()).slice(seen).length;
  assert.ok(arrived <= 5, `${arrived} of 40 reached Keycloak`);
  for (const path of spellings) assert.equal((await post(path)).status, 429, path);
  assert.equal((await post(`${ACTIONS}/authenticate`)).status, 200);
});

test('a place is free again once the answer has gone, also when Keycloak dropped the call', { skip }, async () => {
  docker('restart', '-t', '1', `${net}-kong`); // a fresh count
  kongPort = published(`${net}-kong`, 8000);
  for (let i = 0; i < 60 && (await viaKong('GET', `${ACTIONS}/authenticate`).catch(() => undefined))?.status !== 200; i++) await sleep(500);
  const five = await Promise.all(Array.from({ length: 5 }, () => post(`${RESET}?reply=drop`)));
  assert.ok(five.every((r) => r.seconds > 3.9), 'all five were tried');
  assert.equal((await post(RESET)).status, 200);
});
