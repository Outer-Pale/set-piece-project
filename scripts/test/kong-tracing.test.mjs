// Kong starts every trace (06-07, CONTEXT D-13): without these two settings Kong emits no spans and forwards an
// unsampled traceparent, so the services' parent-based sampler drops the whole trace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = readFileSync(resolve(fileURLToPath(import.meta.url), '../../../compose.base.yaml'), 'utf8');

test('Kong traces every request at full sampling', () => {
  const kong = base.split(/\n  kong:\n/)[1]?.split(/\n  [a-z][\w-]*:\n/)[0] ?? '';
  assert.match(kong, /KONG_TRACING_INSTRUMENTATIONS: all\b/);
  assert.match(kong, /KONG_TRACING_SAMPLING_RATE: "1\.0"/);
});
