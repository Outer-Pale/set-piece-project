import { beforeAll, describe, expect, it } from 'vitest';
import { createExample } from '../../src/edge.ts';
import { requireFaults } from '../../src/faults.ts';
import { SINK_DB } from '../../src/hostdb.ts';
import { deliveries, find, inbox, parkedByCeId, RUN, SINK_SUB, waitFor } from '../../src/host.ts';

// E7-W-13 and E7-C-9 (clause 13): one commit leaves an event, an audit record and a command, and the command's
// outside-transaction handler commits its inbox row. Needs the faults override (the `three-kinds:` name).
beforeAll(() => requireFaults());

async function threeKinds() {
  const made = await createExample(`three-kinds:${RUN}-${Math.random().toString(36).slice(2, 8)}`);
  expect(made.status).toBe(201);
  const event = await find('ev.sample.example', (r) => r.key === made.id && r.headers.ce_type === 'sample.example.created.v1');
  const audit = await find('audit.sample', (r) => safe(r.value).exampleId === made.id);
  const command = await find('cmd.sample-sink', (r) => safe(r.value).exampleId === made.id);
  return { made, event, audit, command };
}

function safe(value: string): { exampleId?: string } {
  try {
    return JSON.parse(value) as { exampleId?: string };
  } catch {
    return {};
  }
}

describe('host: the three record kinds', () => {
  it('three-kinds-delivered', async () => {
    const { made, event, audit, command } = await threeKinds();
    // Each on its own topic with the right type and the connector's stamp.
    expect(event.headers.ce_type).toBe('sample.example.created.v1');
    expect(event.headers.ce_source).toBe('sample');
    expect(audit.headers.ce_type).toBe('sample.audit.fixture.v1');
    expect(audit.headers.ce_source).toBe('sample');
    expect(audit.headers.ce_authtype).toBe('app_user');
    expect(command.headers.ce_type).toBe('sample-sink.record.v1');
    expect(command.headers.ce_source).toBe('sample');
    expect(JSON.parse(command.value)).toEqual({ exampleId: made.id, note: expect.stringContaining(`three-kinds:${RUN}`) as string });
    // One transaction, one tenant and one correlation id on all three.
    expect(audit.headers.ce_tenantid).toBe(event.headers.ce_tenantid);
    expect(command.headers.ce_tenantid).toBe(event.headers.ce_tenantid);
    expect(audit.headers.ce_correlationid).toBe(event.headers.ce_correlationid);
    expect(command.headers.ce_correlationid).toBe(event.headers.ce_correlationid);
  });

  it('outside-transaction-on-compose', async () => {
    const { command } = await threeKinds();
    const ceId = command.headers.ce_id!;
    // sample-sink's handler runs outside a transaction and only calls commit(): its inbox row appears, its delivery row is gone, nothing is parked.
    await waitFor('the command committed in sample-sink', () => inbox(SINK_DB, SINK_SUB, ceId) === 1);
    expect(parkedByCeId(SINK_DB, SINK_SUB, ceId)).toBe(0);
    await waitFor('no delivery row left for sample-sink.commands', () => deliveries(SINK_DB, SINK_SUB) === 0);
  });
});
