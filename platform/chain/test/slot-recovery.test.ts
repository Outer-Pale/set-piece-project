import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { connectRest, waitForState } from '../src/connect-rest.ts';
import { ensureRunning } from '../src/connector-config.ts';
import { consume, waitForId } from '../src/kafka-cli.ts';
import { exampleRow, insertSql } from '../src/outbox-row.ts';
import { psql } from '../src/psql.ts';
import { compose, COMPOSE, ROOT, sleep } from '../src/target.ts';

const CONNECTOR = 'cdc-sample';
const OVERRIDE = `${ROOT}platform/chain/overrides/slot-test.yaml`;

const slotReason = () =>
  psql('postgres', 'postgres', `select coalesce(invalidation_reason, '') from pg_replication_slots where slot_name = 'cdc_sample';`).trim();

function recreatePostgres(withOverride: boolean): void {
  const args = [...(withOverride ? ['-f', OVERRIDE] : []), 'up', '-d', '--force-recreate', '--wait', 'postgres'];
  const r = compose(args, undefined, 240_000);
  expect(r.status, r.stderr).toBe(0);
}

describe('slot recovery runbook (E7-R-2, E7-R-3, clause 14)', () => {
  it('slot-recovery-runbook', async () => {
    // Applied here with -f and never by an up script: production keeps max_slot_wal_keep_size=10GB.
    let failed = false;
    recreatePostgres(true);
    try {
      expect(psql('postgres', 'postgres', 'show max_slot_wal_keep_size;').trim()).toBe('64MB');
      await ensureRunning(CONNECTOR);

      // Two keys, two versions each, delivered once before the slot is lost.
      const k1 = randomUUID();
      const k2 = randomUUID();
      const rows = [
        exampleRow({ aggregateid: k1, ce_aggregateversion: 1 }),
        exampleRow({ aggregateid: k2, ce_aggregateversion: 1 }),
        exampleRow({ aggregateid: k1, ce_aggregateversion: 2 }),
        exampleRow({ aggregateid: k2, ce_aggregateversion: 2 }),
      ];
      for (const r of rows) psql('sample_owner', 'sample', `${insertSql(r)};`);
      await waitForId('ev.sample.example', 'svc-sample', rows[3]!.id, 90_000);
      await waitForId('ev.sample.example', 'svc-sample', rows[2]!.id, 30_000);

      // Stop the connector so nothing advances the slot, then push the WAL past the 64MB cap and checkpoint until
      // Postgres removes what the slot needs. Only wal_removed counts: PG 18's idle timeout would also invalidate.
      expect(connectRest('PUT', `/connectors/${CONNECTOR}/stop`).code).toBeLessThan(300);
      await waitForState(CONNECTOR, 'STOPPED');
      psql('postgres', 'postgres', 'create table if not exists wal_filler (pad text);');
      const deadline = Date.now() + 120_000;
      let reason = '';
      for (let round = 0; Date.now() < deadline; round++) {
        psql('postgres', 'postgres', "insert into wal_filler select repeat('x', 1000) from generate_series(1, 100000);");
        psql('postgres', 'postgres', 'select pg_switch_wal();');
        psql('postgres', 'postgres', 'checkpoint;');
        reason = slotReason();
        if (reason !== '') break;
        await sleep(2_000);
      }
      psql('postgres', 'postgres', 'drop table if exists wal_filler;');
      expect(reason).toBe('wal_removed');
      expect(psql('postgres', 'postgres', `select wal_status from pg_replication_slots where slot_name = 'cdc_sample';`).trim()).toBe('lost');

      // The runbook.
      const run = spawnSync(`${ROOT}scripts/slot-recovery`, ['sample'], {
        env: { ...process.env, COMPOSE },
        encoding: 'utf8',
        timeout: 240_000,
      });
      if (run.status === 3) {
        // OQ-6: record exactly what Connect answers to the offsets reset (the connector is stopped here).
        const again = connectRest('DELETE', `/connectors/${CONNECTOR}/offsets`);
        throw new Error(`OQ-6: Connect refused DELETE /connectors/${CONNECTOR}/offsets with ${again.code}: ${again.body}\n${run.stderr}`);
      }
      expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
      expect(run.stdout).toContain('PASS slot recovery sample');
      await waitForState(CONNECTOR, 'RUNNING');

      // The re-snapshot sends every retained row again, ordered by seq: each key's records are the originals
      // followed by the same ones in version order.
      const wanted = (k: string) => rows.filter((r) => r.aggregateid === k).map((r) => r.id);
      const seen = await consume({
        topic: 'ev.sample.example',
        principal: 'svc-sample',
        windowMs: 120_000,
        until: (rs) => [k1, k2].every((k) => rs.filter((r) => r.key === k).length >= 4),
      });
      for (const k of [k1, k2]) {
        const ids = seen.filter((r) => r.key === k).map((r) => r.headers.ce_id);
        expect(ids.length, `key ${k} re-delivered`).toBeGreaterThanOrEqual(4);
        expect(ids.slice(0, 2)).toEqual(wanted(k));
        expect(ids.slice(-2)).toEqual(wanted(k));
      }
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      // Put the normal Postgres command and the generated connector back for any later file. A failure here must
      // not hide the error that made the test fail.
      try {
        recreatePostgres(false);
        connectRest('PUT', `/connectors/${CONNECTOR}/resume`);
        // Recreating Postgres can kill any connector's task for good (Debezium: "Unable to get last available log
        // position"), not only this one's, so every connector is brought back for the later files.
        for (const name of JSON.parse(connectRest('GET', '/connectors').body) as string[]) {
          await ensureRunning(name, failed ? 30_000 : 120_000);
        }
      } catch (cleanup) {
        if (!failed) throw cleanup;
        console.error('slot-recovery cleanup failed:', cleanup);
      }
    }
  }, 600_000);
});
