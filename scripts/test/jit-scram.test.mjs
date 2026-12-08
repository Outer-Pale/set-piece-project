import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scramVerifier } from '../scram.mjs';

test('verifier: fresh salt each call, 32-byte keys, iteration count as given', () => {
  const a = scramVerifier('pw');
  const b = scramVerifier('pw');
  assert.notEqual(a, b);
  const m = /^SCRAM-SHA-256\$(\d+):([^$]+)\$([^:]+):(.+)$/.exec(scramVerifier('pw', Buffer.alloc(16, 1), 7));
  assert.ok(m);
  assert.equal(m[1], '7');
  assert.equal(Buffer.from(m[2], 'base64').length, 16);
  assert.equal(Buffer.from(m[3], 'base64').length, 32);
  assert.equal(Buffer.from(m[4], 'base64').length, 32);
});

test('verifier differs for a password with a trailing newline (secret files carry none)', () => {
  const salt = Buffer.alloc(16, 2);
  assert.notEqual(scramVerifier('pw', salt), scramVerifier('pw\n', salt));
});
