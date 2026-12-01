import { describe, expect, it } from 'vitest';
import { connectRest, waitForState } from '../src/connect-rest.ts';
import { waitForId } from '../src/kafka-cli.ts';
import { exampleRow, insertSql, type OutboxRow } from '../src/outbox-row.ts';
import { psql } from '../src/psql.ts';


const CONNECTOR = 'cdc-sample';

// Wait for a committed row to be delivered (more than the 30 s window for the first one: the connector's
// snapshot and the consumer's group join come first).
const ARRIVE_MS = 90_000;

function commit(row: OutboxRow): void {
  psql('sample_owner', 'sample', `${insertSql(row)};`);
}

/** The CloudEvents attributes a consumer assembles from the headers and the body (ADR 0025). */
function assemble(h: Record<string, string>, body: string) {
  return {
    specversion: h.ce_specversion,
    id: h.ce_id,
    source: h.ce_source,
    type: h.ce_type,
    subject: h.ce_subject,
    time: h.ce_time,
    datacontenttype: h['content-type'],
    dataschema: h.ce_dataschema,
    data: JSON.parse(body) as unknown,
  };
}

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

describe('connector: committed rows arrive', () => {
  it('commit-arrives-with-every-header', async () => {
    const row = exampleRow();
    commit(row);
    const records = await waitForId('ev.sample.example', 'svc-sample', row.id, ARRIVE_MS);
    const mine = records.filter((r) => r.headers.ce_id === row.id);
    expect(mine).toHaveLength(1);
    const { headers: h, key, value } = mine[0]!;

    expect(key).toBe(row.aggregateid);
    expect(JSON.parse(value)).toEqual(row.payload);
    expect(h.ce_id).toBe(row.id);
    expect(h.ce_type).toBe(row.type);
    expect(h.ce_subject).toBe(row.ce_subject);
    expect(h.ce_dataschema).toBe(row.ce_dataschema);
    expect(h.ce_tenantid).toBe(row.ce_tenantid);
    expect(h.ce_aggregateversion).toBe(String(row.ce_aggregateversion));
    expect(h.ce_correlationid).toBe(row.ce_correlationid);
    expect(h.ce_causationid).toBe(row.ce_causationid);
    expect(h.ce_traceparent).toBe(row.ce_traceparent);
    expect(h.ce_authtype).toBe(row.ce_authtype);
    expect(h.ce_authid).toBe(row.ce_authid);
    expect(h.ce_authclaims).toBe(row.ce_authclaims);
    expect(h.ce_specversion).toBe('1.0');
    expect(h.ce_source).toBe('sample');
    expect(h['content-type']).toBe('application/json');
    // A8: ce_time is a timestamptz column; its header must be RFC 3339 and the same instant.
    expect(h.ce_time).toMatch(RFC3339);
    expect(new Date(h.ce_time!).getTime()).toBe(new Date(row.ce_time).getTime());

    const event = assemble(h, value);
    expect(event.specversion).toBe('1.0');
    for (const attr of ['id', 'source', 'type', 'subject'] as const) expect(event[attr], attr).toBeTruthy();
    expect(() => new URL(event.dataschema!)).not.toThrow();
    expect(event.data).toEqual(row.payload);
  });

  it('commit-survives-connector-restart', async () => {
    // Resume however this test ends, so the later files still have a running connector.
    expect(connectRest('PUT', `/connectors/${CONNECTOR}/stop`).code).toBeLessThan(300);
    try {
      await waitForState(CONNECTOR, 'STOPPED');
      const row = exampleRow();
      commit(row);
      expect(connectRest('PUT', `/connectors/${CONNECTOR}/resume`).code).toBeLessThan(300);
      await waitForState(CONNECTOR, 'RUNNING');
      const records = await waitForId('ev.sample.example', 'svc-sample', row.id, ARRIVE_MS);
      // At least once (clause 2): the row arrives, possibly more than once, never zero times.
      expect(records.filter((r) => r.headers.ce_id === row.id).length).toBeGreaterThanOrEqual(1);
    } finally {
      connectRest('PUT', `/connectors/${CONNECTOR}/resume`);
      await waitForState(CONNECTOR, 'RUNNING');
    }
  });
});
