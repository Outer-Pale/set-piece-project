import { randomUUID } from 'node:crypto';
import { beforeAll } from 'vitest';
import { edgeCall, EXAMPLES_PATH } from '../../src/edge.ts';
import { waitFor } from '../../src/host.ts';

// chain-check recreates sample with the faults override just before the tests, and Kong's health checker keeps the new
// container out until two checks pass, so Kong answers 503 for a few seconds (plan 04-29). Before each file, wait until a
// read of an example that does not exist reaches sample (404) rather than stopping at Kong (503).
beforeAll(async () => {
  await waitFor('Kong routes to sample', async () => (await edgeCall('GET', `${EXAMPLES_PATH}/${randomUUID()}`)).status !== 503, 60_000, 2000);
});
