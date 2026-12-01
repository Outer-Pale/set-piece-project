import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub, status } from './stub-connect.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'connector-up.sh');
const CONFIG = '{"connector.class":"io.debezium.connector.postgresql.PostgresConnector","database.password.file":"/run/secrets/SECRET_PATH_MARKER"}\n';

function run(stub, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'connup-'));
  const file = join(dir, 'sample.json');
  writeFileSync(file, CONFIG);
  return new Promise((resolve) => {
    const child = spawn('bash', [script, 'sample', file], {
      env: { ...process.env, CONNECT_URL: stub.url, CONNECTOR_POLL_S: '1', CONNECTOR_TIMEOUT_S: '20', ...env },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const t0 = Date.now();
    child.on('close', (code) => {
      rmSync(dir, { recursive: true, force: true });
      resolve({ code, out, ms: Date.now() - t0 });
    });
  });
}

test('connector-up: RUNNING first time', async () => {
  const stub = await startStub({ statuses: [status('RUNNING', ['RUNNING'])] });
  try {
    const r = await run(stub);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /PASS connector sample RUNNING/);
    assert.equal(stub.seen.puts.length, 1);
    assert.equal(stub.seen.puts[0].path, '/connectors/sample/config');
    assert.equal(stub.seen.puts[0].body.toString(), CONFIG);
    assert.equal(stub.seen.restarts.length, 0);
  } finally {
    await stub.close();
  }
});

test('connector-up: task FAILED then repaired by an onlyFailed restart', async () => {
  const stub = await startStub({
    statuses: [status('RUNNING', ['FAILED']), status('RUNNING', ['FAILED']), status('RUNNING', ['RUNNING'])],
  });
  try {
    const r = await run(stub);
    assert.equal(r.code, 0, r.out);
    assert.ok(stub.seen.restarts.length >= 1);
    assert.equal(stub.seen.restarts[0], '/connectors/sample/restart?includeTasks=true&onlyFailed=true');
  } finally {
    await stub.close();
  }
});

test('connector-up: never RUNNING exits 1 after the timeout, naming the states', async () => {
  const stub = await startStub({ statuses: [status('UNASSIGNED', ['UNASSIGNED'])] });
  try {
    const r = await run(stub, { CONNECTOR_TIMEOUT_S: '3' });
    assert.equal(r.code, 1, r.out);
    assert.ok(r.ms < 6000, `took ${r.ms} ms`);
    assert.match(r.out, /FAIL connector sample not RUNNING after 3s \(connector=UNASSIGNED tasks=UNASSIGNED\)/);
  } finally {
    await stub.close();
  }
});

test('connector-up: Connect not up yet, then healthy', async () => {
  const stub = await startStub({ upAfterMs: 2000, statuses: [status('RUNNING', ['RUNNING'])] });
  try {
    const r = await run(stub);
    assert.equal(r.code, 0, r.out);
    assert.ok(stub.seen.gets >= 2);
    assert.equal(stub.seen.puts.length, 1);
  } finally {
    await stub.close();
  }
});

test('connector-up: Connect never up exits 1', async () => {
  const stub = await startStub({ upAfterMs: 60000, statuses: [status('RUNNING', ['RUNNING'])] });
  try {
    const r = await run(stub, { CONNECTOR_TIMEOUT_S: '2' });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FAIL/);
    assert.equal(stub.seen.puts.length, 0);
  } finally {
    await stub.close();
  }
});

test('connector-up: PUT refused with 400 prints the code and message, not the config', async () => {
  const stub = await startStub({
    putStatus: 400,
    putBody: '{"error_code":400,"message":"Connector configuration is invalid"}',
    statuses: [status('RUNNING', ['RUNNING'])],
  });
  try {
    const r = await run(stub);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /400/);
    assert.match(r.out, /Connector configuration is invalid/);
    assert.ok(!r.out.includes('SECRET_PATH_MARKER'), r.out);
    assert.ok(!r.out.includes('PostgresConnector'), r.out);
  } finally {
    await stub.close();
  }
});

test('connector-up: usage error without arguments exits 2', async () => {
  const stub = await startStub({ statuses: [status('RUNNING', ['RUNNING'])] });
  try {
    const code = await new Promise((res) => spawn('bash', [script]).on('close', res));
    assert.equal(code, 2);
  } finally {
    await stub.close();
  }
});
