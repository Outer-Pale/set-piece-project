import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { buildCompose } from '../compose.ts';
import { loadDeclarations } from '../inputs.ts';

const here = import.meta.dirname;
const text = (n: string) => readFileSync(join(here, `fixtures/declarations/${n}.json`), 'utf8');
const sampleText = text('sample');
const load = (...names: string[]) => loadDeclarations(names.map((n) => ({ path: `${n}.json`, text: text(n) })));
const sample = () => load('sample');

describe('golden', () => {
  it('compose.services.yaml for the sample fixture matches the golden file', () => {
    const golden = join(here, 'golden/compose.services.yaml');
    if (process.env.UPDATE_GOLDEN) writeFileSync(golden, buildCompose(sample()));
    expect(buildCompose(sample())).toBe(readFileSync(golden, 'utf8'));
  });
});

describe('the sample entry', () => {
  const doc = parse(buildCompose(sample()));
  const s = doc.services.sample;
  it('takes its image from IMAGE_SAMPLE and sits on the services network', () => {
    expect(s.image).toBe('${IMAGE_SAMPLE:?}');
    expect(s.networks).toEqual(['services']);
  });
  it('has the exec-form health check and the 30 s drain grace (REQ-3.12, REQ-3.13)', () => {
    expect(s.healthcheck).toEqual({
      test: ['CMD', 'node', '/app/node_modules/@outer-pale/chassis-core/bin/health.js'],
      interval: '5s',
      retries: 3,
      start_period: '60s',
    });
    expect(s.stop_grace_period).toBe('30s');
  });
  it('is hardened (4.12b, T-02-24)', () => {
    expect(s.read_only).toBe(true);
    expect(s.cap_drop).toEqual(['ALL']);
    expect(s.security_opt).toEqual(['no-new-privileges:true']);
    expect(s.user).toBe('65532:65532');
    expect(s.tmpfs).toEqual(['/tmp']);
    expect(s.mem_limit).toBeTruthy();
    expect(s.pids_limit).toBeGreaterThan(0);
  });
  it('logs through fluentd without blocking the service (T-02-26)', () => {
    expect(s.logging.driver).toBe('fluentd');
    expect(s.logging.options['fluentd-async']).toBe('true');
    expect(s.logging.options.mode).toBe('non-blocking');
  });
  it('names itself to telemetry', () => {
    expect(s.environment.OTEL_SERVICE_NAME).toBe('sample');
    expect(s.environment.OTEL_EXPORTER_OTLP_ENDPOINT).toMatch(/^http:\/\//);
  });
  it('has no migrate or connector entries yet', () => {
    expect(Object.keys(doc.services).filter((n) => /-(migrate|connector)$/.test(n))).toEqual([]);
  });
});

describe('uses and secrets', () => {
  const withExtras = () => {
    const d = JSON.parse(sampleText);
    d.uses = ['postgres', 'kafka'];
    d.secrets = ['sample_db_password'];
    return loadDeclarations([{ path: 'sample.json', text: JSON.stringify(d) }]);
  };
  const s = parse(buildCompose(withExtras())).services.sample;
  it('waits for each used service to be healthy', () => {
    expect(s.depends_on).toEqual({ kafka: { condition: 'service_healthy' }, postgres: { condition: 'service_healthy' } });
  });
  it('mounts each declared secret long form at /run/secrets/chassis/<name> (D-10)', () => {
    expect(s.secrets).toEqual([{ source: 'sample_db_password', target: '/run/secrets/chassis/sample_db_password' }]);
  });
});
