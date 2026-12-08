import { randomUUID } from 'node:crypto';

// One complete chassis_outbox row. Column names are the connector's contract (design-checkpoint 4.2).
export interface OutboxRow {
  id: string;
  kind: 'event' | 'command' | 'audit';
  topic: string;
  aggregatetype: string | null;
  aggregateid: string;
  type: string;
  payload: unknown;
  ce_subject: string;
  ce_time: string;
  ce_dataschema: string;
  ce_tenantid: string;
  ce_aggregateversion: number | null;
  ce_correlationid: string | null;
  ce_causationid: string | null;
  ce_traceparent: string | null;
  ce_authtype: string;
  ce_authid: string;
  ce_authclaims: string | null;
  ce_specversion: string;
}

const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');

/** A committed-looking sample.example.created.v1 row with every column set, so every header is checked. */
export function exampleRow(overrides: Partial<OutboxRow> = {}): OutboxRow {
  const aggregateid = randomUUID();
  return {
    id: randomUUID(),
    kind: 'event',
    topic: 'ev.sample.example',
    aggregatetype: 'example',
    aggregateid,
    type: 'sample.example.created.v1',
    payload: { id: aggregateid, name: 'chain test', version: 1 },
    ce_subject: `example/${aggregateid}`,
    ce_time: '2026-12-01T10:20:30.123456+00:00',
    ce_dataschema: 'https://outer-pale.github.io/set-piece-project/sample/sample.example.created.v1/1.json',
    ce_tenantid: '6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90',
    ce_aggregateversion: 1,
    ce_correlationid: randomUUID(),
    ce_causationid: randomUUID(),
    ce_traceparent: `00-${hex(32)}-${hex(16)}-01`,
    ce_authtype: 'app_user',
    ce_authid: 'chain-user',
    ce_authclaims: '{"client_id":"chain-client"}',
    ce_specversion: '1.0',
    ...overrides,
  };
}

const lit = (v: unknown): string => {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return String(v);
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return `'${s.replaceAll("'", "''")}'`;
};

/** `insert into chassis_outbox (...) values (...)`, with the payload as jsonb. No trailing semicolon. */
export function insertSql(row: OutboxRow): string {
  const cols = Object.keys(row) as (keyof OutboxRow)[];
  const values = cols.map((c) => (c === 'payload' ? `${lit(row[c])}::jsonb` : lit(row[c])));
  return `insert into chassis_outbox (${cols.join(', ')}) values (${values.join(', ')})`;
}
