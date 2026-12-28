import { describe, expect, it } from 'vitest';
import { claimsOf, accessToken, createExample, person } from '../../src/edge.ts';
import { connectRest, waitForState } from '../../src/connect-rest.ts';
import { SAMPLE_DB, sql } from '../../src/hostdb.ts';
import { find, RUN, waitFor } from '../../src/host.ts';
import { waitForSpan } from '../../src/traces.ts';
import { compose, ROOT } from '../../src/target.ts';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

// R-14 (the actor), E7-G-7 (connector containers and repair) and E7-C-15 (the trace across Kafka).

const SERVICES = ['people', 'sample', 'sample-sink'] as const;

describe('host: actor, connector and trace', () => {
  it('person-actor-in-headers', async () => {
    const claims = claimsOf(await accessToken());
    const made = await createExample(`chain-${RUN}-actor`);
    expect(made.status).toBe(201);
    const rec = await find('ev.sample.example', (r) => r.key === made.id && r.headers.ce_type === 'sample.example.created.v1');
    expect(rec.headers.ce_authtype).toBe('app_user');
    expect(rec.headers.ce_authid).toBe(claims.sub);
    const authclaims = JSON.parse(rec.headers.ce_authclaims!) as Record<string, string>;
    expect(Object.keys(authclaims)).toEqual(['client_id']);
    expect(authclaims.client_id).toBeTruthy();
    expect(rec.headers.ce_tenantid).toBe((await person()).tenant_id);
    expect(rec.headers.ce_correlationid).toBeTruthy();
  });

  // Plan 3.1: people records each organisation at start-up, so the person's has one event, sent by the service itself.
  it('people-organisation-event', async () => {
    const tenant = (await person()).tenant_id;
    const rec = await find('ev.people.organisation', (r) => r.key === tenant);
    expect(rec.headers).toMatchObject({
      ce_type: 'people.organisation.created.v1',
      ce_source: 'people',
      ce_tenantid: tenant,
      ce_authid: 'svc:people',
      ce_aggregateversion: '1',
    });
    expect(sql('people', `select id || ' ' || version from organisations where tenant_id = '${tenant}'`)).toBe(`${tenant} 1`);
  });

  it('connector-container-ready', async () => {
    for (const svc of SERVICES) {
      const ps = compose(['ps', '-a', '--format', 'json', `${svc}-connector`]);
      expect(ps.status, ps.stderr).toBe(0);
      const rows = ps.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { State: string; ExitCode: number });
      expect(rows, `${svc}-connector`).toHaveLength(1);
      expect(rows[0]).toMatchObject({ State: 'exited', ExitCode: 0 });
      await waitForState(`cdc-${svc}`, 'RUNNING', 30_000);
    }
  });

  it('failed-task-restarted-by-up', { timeout: 900_000 }, async () => {
    const role = `${SAMPLE_DB}_cdc`;
    try {
      // Debezium cannot log in, so its task fails on restart.
      sql(SAMPLE_DB, `alter role ${role} nologin; select pg_terminate_backend(pid) from pg_stat_activity where usename = '${role}';`);
      connectRest('POST', '/connectors/cdc-sample/tasks/0/restart');
      await waitFor('the task FAILED', () => {
        const r = connectRest('GET', '/connectors/cdc-sample/status');
        return r.code === 200 && (JSON.parse(r.body) as { tasks: { state: string }[] }).tasks.some((t) => t.state === 'FAILED');
      }, 180_000, 3000);
    } finally {
      sql(SAMPLE_DB, `alter role ${role} login;`);
    }
    // `scripts/up` runs the connector containers again, which repair a failed task (design-checkpoint 4.10).
    // --dev, as the stack was brought up: it keeps the seeded test person, and refuses a deployed host. up recreates
    // sample without the faults override, so it goes back on for the tests after this one (plan 04-29).
    const up = spawnSync(`${ROOT}scripts/up`, ['--dev'], { encoding: 'utf8', timeout: 600_000, maxBuffer: 64 * 1024 * 1024 });
    expect(up.status, (up.stderr ?? '').slice(-400)).toBe(0);
    const faults = compose(['-f', `${ROOT}platform/chain/overrides/faults.yaml`, 'up', '-d', '--no-deps', '--wait', '--force-recreate', 'sample'], undefined, 180_000);
    expect(faults.status, faults.stderr.slice(-400)).toBe(0);
    // Kong's health checker marked the recreated sample down; it routes again after two good checks.
    await waitFor('Kong routes to sample again', async () => (await createExample(`chain-${RUN}-back`)).status === 201, 60_000, 2000);
    await waitForState('cdc-sample', 'RUNNING', 120_000);
  });

  it('trace-continues-across-kafka', async () => {
    // The trace across Kafka (E7-C-15): the consumer's span `<subscriber> process` is a child of the producer's span
    // that the outbox row names in ce_traceparent. Whether sample adopts a caller's traceparent at its HTTP edge is
    // Phase 6's trace criterion, not this one (plan 04-29), so the trace id is read from the record. An unsampled
    // trace exports no spans, so the record must carry a sampled flag: Kong samples every trace
    // (KONG_TRACING_SAMPLING_RATE, as Phase 6's 06-07 sets it).
    const sampled = `00-${randomBytes(16).toString('hex')}-${randomBytes(8).toString('hex')}-01`;
    const made = await createExample(`chain-${RUN}-trace`, { traceparent: sampled });
    expect(made.status).toBe(201);
    const rec = await find('ev.sample.example', (r) => r.key === made.id && r.headers.ce_type === 'sample.example.created.v1');
    const m = /^00-([0-9a-f]{32})-[0-9a-f]{16}-([0-9a-f]{2})$/.exec(rec.headers.ce_traceparent ?? '');
    expect(m?.[2], `ce_traceparent ${rec.headers.ce_traceparent} is not sampled`).toBe('01');
    const traceId = m?.[1];
    const names = await waitForSpan(traceId!, 'sample.example process');
    expect(names).toContain('sample.example process');
  });
});
