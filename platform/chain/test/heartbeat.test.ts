import { describe, expect, it } from 'vitest';
import { ensureRunning, generatedConfig, putConfig } from '../src/connector-config.ts';
import { psql } from '../src/psql.ts';
import { sleep } from '../src/target.ts';

const CONNECTOR = 'cdc-sample';
const flush = () => psql('postgres', 'postgres', `select confirmed_flush_lsn from pg_replication_slots where slot_name = 'cdc_sample';`).trim();

describe('heartbeat (E7-R-1)', () => {
  it('heartbeat-moves-quiet-slot', async () => {
    // A test copy of the generated config with a 5 s heartbeat; the committed file is never touched.
    const fast = { ...generatedConfig(), 'heartbeat.interval.ms': '5000' };
    expect(fast['heartbeat.interval.ms']).not.toBe(generatedConfig()['heartbeat.interval.ms']);
    try {
      expect(putConfig(CONNECTOR, fast)).toBeLessThan(300);
      await ensureRunning(CONNECTOR);
      await sleep(8_000); // let the first heartbeats settle
      const before = flush();
      expect(before).toMatch(/^[0-9A-F]+\/[0-9A-F]+$/);

      // Writes only to another database: the sample slot has nothing to decode, but the server's WAL moves.
      psql('postgres', 'postgres', 'create table if not exists heartbeat_quiet (n int);');
      const deadline = Date.now() + 60_000;
      let moved = false;
      while (Date.now() < deadline && !moved) {
        psql('postgres', 'postgres', 'insert into heartbeat_quiet select g from generate_series(1, 1000) g;');
        await sleep(6_000); // longer than one 5 s interval each turn
        moved = psql('postgres', 'postgres', `select confirmed_flush_lsn > '${before}'::pg_lsn from pg_replication_slots where slot_name = 'cdc_sample';`).trim() === 't';
      }
      expect(moved, `confirmed_flush_lsn stayed at ${before} for 60 s`).toBe(true);
    } finally {
      putConfig(CONNECTOR, generatedConfig());
      await ensureRunning(CONNECTOR);
      psql('postgres', 'postgres', 'drop table if exists heartbeat_quiet;');
    }
  }, 300_000);
});
