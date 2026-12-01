import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStub, status } from './stub-connect.mjs';

// Connect reports the connector RUNNING before its task is assigned, and a task can fail while the connector stays
// RUNNING. connector-up.sh must wait for every task: the service starts only after this one-shot exits 0.
const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'connector-up.sh');

function run(stub, timeout = '3') {
  const dir = mkdtempSync(join(tmpdir(), 'jit-connup-'));
  const file = join(dir, 'sample-sink.json');
  writeFileSync(file, '{"connector.class":"x"}\n');
  return new Promise((resolve) => {
    const child = spawn('bash', [script, 'cdc-sample-sink', file], {
      env: { ...process.env, CONNECT_URL: stub.url, CONNECTOR_POLL_S: '1', CONNECTOR_TIMEOUT_S: timeout },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      rmSync(dir, { recursive: true, force: true });
      resolve({ code, out });
    });
  });
}

test('connector-up: a RUNNING connector with no task, or with one task still failed, is not RUNNING', async () => {
  for (const tasks of [[], ['RUNNING', 'FAILED']]) {
    const stub = await startStub({ statuses: [status('RUNNING', tasks)] });
    try {
      const r = await run(stub);
      assert.equal(r.code, 1, `${JSON.stringify(tasks)}: ${r.out}`);
      assert.doesNotMatch(r.out, /PASS/);
      assert.equal(stub.seen.puts[0].path, '/connectors/cdc-sample-sink/config');
      if (tasks.includes('FAILED')) {
        assert.ok(stub.seen.restarts.length >= 1, r.out);
        assert.equal(stub.seen.restarts[0], '/connectors/cdc-sample-sink/restart?includeTasks=true&onlyFailed=true');
      }
    } finally {
      await stub.close();
    }
  }
});
