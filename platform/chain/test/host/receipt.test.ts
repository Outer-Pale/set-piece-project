import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { person } from '../../src/edge.ts';
import { requireFaults } from '../../src/faults.ts';
import { SAMPLE_DB, SINK_DB } from '../../src/hostdb.ts';
import { inbox, parkedByCeId, parkedByKey, produce, RUN, SAMPLE_SUB, SINK_SUB, sentinelCommand, sentinelEvent, waitFor } from '../../src/host.ts';
import { waitForLogCode } from '../../src/logs.ts';

// E7-C-2, E7-C-6, E7-C-8 and E7-C-9 (clauses 5, 9 and 10): what the consumer does with records that are malformed or forged.
// Records are produced as the operator's `admin` principal with hand-made headers; each check also shows the next record still flows.
let tenant = '';
beforeAll(async () => {
  requireFaults();
  tenant = (await person()).tenant_id;
});

describe('host: records that are wrong on receipt', () => {
  it('missing-field-parked-on-receipt', async () => {
    const since = Date.now();
    const key = `chain-${RUN}-mf`;
    const event = produce({ topic: 'ev.sample.example', key, source: 'sample', type: 'sample.example.created.v1', tenant, payload: { id: key, version: 1 } });
    await waitFor('the event without `name` parked', () => parkedByKey(SAMPLE_DB, SAMPLE_SUB, key) === 1);
    expect(parkedByCeId(SAMPLE_DB, SAMPLE_SUB, event)).toBe(1);
    expect(inbox(SAMPLE_DB, SAMPLE_SUB, event)).toBe(0);
    await sentinelEvent(tenant, 'after-missing-name');
    expect((await waitForLogCode({ service: 'sample', code: 'chassis.events.schema_invalid_parked', since })).length).toBeGreaterThan(0);

    const cmdKey = `chain-${RUN}-mfc`;
    const command = produce({
      topic: 'cmd.sample-sink', key: cmdKey, source: 'sample', type: 'sample-sink.record.v1', tenant, payload: { exampleId: randomUUID() },
    });
    await waitFor('the command without `note` parked', () => parkedByKey(SINK_DB, SINK_SUB, cmdKey) === 1);
    expect(parkedByCeId(SINK_DB, SINK_SUB, command)).toBe(1);
    expect(inbox(SINK_DB, SINK_SUB, command)).toBe(0);
    await sentinelCommand(tenant, 'after-missing-note');
  });

  it('forged-record-dropped-with-event-code', async () => {
    const since = Date.now();
    const key = `chain-${RUN}-forged`;
    const forged = produce({
      topic: 'ev.sample.example', key, source: 'other', type: 'sample.example.created.v1', tenant, payload: { id: key, name: `chain-${RUN}-forged`, version: 1 },
    });
    await sentinelEvent(tenant, 'after-forged');
    const lines = await waitForLogCode({ service: 'sample', code: 'chassis.events.sender_mismatch', since });
    expect(lines.length).toBeGreaterThan(0);
    expect(inbox(SAMPLE_DB, SAMPLE_SUB, forged)).toBe(0);
    expect(parkedByCeId(SAMPLE_DB, SAMPLE_SUB, forged)).toBe(0);
  });

  it('undeclared-command-sender-dropped', async () => {
    const since = Date.now();
    const key = `chain-${RUN}-nosender`;
    // sample-sink accepts commands from sample only (platform/index.json senders); sample-peer is a real service that is not declared.
    const dropped = produce({
      topic: 'cmd.sample-sink', key, source: 'sample-peer', type: 'sample-sink.record.v1', tenant, payload: { exampleId: randomUUID(), note: `chain-${RUN}` },
    });
    await sentinelCommand(tenant, 'after-undeclared-sender');
    expect((await waitForLogCode({ service: 'sample-sink', code: 'chassis.events.undeclared_command_sender', since })).length).toBeGreaterThan(0);
    expect(inbox(SINK_DB, SINK_SUB, dropped)).toBe(0);
    expect(parkedByCeId(SINK_DB, SINK_SUB, dropped)).toBe(0);
    expect(parkedByKey(SINK_DB, SINK_SUB, key)).toBe(0);
  });

  it('command-target-mismatch-dropped', async () => {
    const since = Date.now();
    const key = `chain-${RUN}-wrongtarget`;
    // A command type naming another target, on sample-sink's topic, from the declared sender.
    const dropped = produce({
      topic: 'cmd.sample-sink', key, source: 'sample', type: 'other.record.v1', tenant, payload: { exampleId: randomUUID(), note: `chain-${RUN}` },
    });
    await sentinelCommand(tenant, 'after-wrong-target');
    expect((await waitForLogCode({ service: 'sample-sink', code: 'chassis.events.command_target_mismatch', since })).length).toBeGreaterThan(0);
    expect(inbox(SINK_DB, SINK_SUB, dropped)).toBe(0);
    expect(parkedByCeId(SINK_DB, SINK_SUB, dropped)).toBe(0);
  });
});
