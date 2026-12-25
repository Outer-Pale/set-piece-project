// scripts/secret-set at a terminal (OP-468), the way docs/coolify.md tells the operator to run it: from another
// folder, by absolute path, pasting at the prompt. util-linux's `script` gives it the terminal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = resolve(fileURLToPath(import.meta.url), '../../secret-set');
const skip = spawnSync('script', ['--version']).status === 0 ? false : 'util-linux script is not installed';

function checkout(old) {
  const repo = mkdtempSync(join(tmpdir(), 'jit-secret-set-'));
  for (const d of ['scripts', 'platform', 'secrets']) mkdirSync(join(repo, d));
  copyFileSync(SOURCE, join(repo, 'scripts/secret-set'));
  writeFileSync(join(repo, 'platform/secrets.base.yaml'), 'secrets:\n  smtp_password: supplied\n');
  writeFileSync(join(repo, 'secrets/smtp_password'), old, { mode: 0o444 });
  return { repo, read: () => readFileSync(join(repo, 'secrets/smtp_password'), 'utf8') };
}

/** Runs secret-set on a terminal and sends `keys` once it has asked. Returns its exit code and all the terminal showed. */
function atPrompt(repo, keys) {
  return new Promise((done, fail) => {
    const p = spawn('script', ['-qec', `bash '${join(repo, 'scripts/secret-set')}' smtp_password`, '/dev/null'], {
      cwd: tmpdir(),
      env: { ...process.env, SHELL: '/bin/sh', LC_ALL: 'C.UTF-8' },
    });
    let shown = '';
    let sent = false;
    const timer = setTimeout(() => { p.kill('SIGKILL'); fail(new Error(`no exit within 20 s; the terminal showed: ${shown}`)); }, 20_000);
    const seen = (b) => {
      shown += b;
      if (sent || !shown.includes('smtp_password')) return;
      sent = true;
      setTimeout(() => p.stdin.write(keys), 300); // after the prompt has turned echo off
    };
    p.stdout.on('data', seen);
    p.stderr.on('data', seen);
    p.stdin.on('error', () => {});
    p.on('error', fail);
    p.on('close', (code) => { clearTimeout(timer); done({ code, shown }); });
  });
}

test('prompt-hidden: a value pasted at the prompt is stored unaltered and never shown', { skip }, async () => {
  const c = checkout('');
  const value = 'p$HOME"x\'y\\n `id` *#!%s';
  const r = await atPrompt(c.repo, `${value}\r`);
  assert.equal(r.code, 0, r.shown);
  assert.equal(c.read(), value);
  assert.ok(!r.shown.includes(value), 'the terminal showed the value');
});

test('prompt-spaces: a value that starts or ends with a space is stored as typed, as it is from a file', { skip }, async () => {
  const c = checkout('');
  const value = ' two words ';
  const r = await atPrompt(c.repo, `${value}\r`);
  assert.equal(r.code, 0, r.shown);
  assert.equal(c.read(), value);
});

test('prompt-abort: Ctrl-C or Ctrl-D at the prompt keeps the current value and leaves no other file', { skip }, async () => {
  for (const key of ['\x03', '\x04']) {
    const c = checkout('current');
    const r = await atPrompt(c.repo, key);
    assert.notEqual(r.code, 0, r.shown);
    assert.equal(c.read(), 'current');
    assert.deepEqual(readdirSync(join(c.repo, 'secrets')), ['smtp_password']);
  }
});
