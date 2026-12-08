import { readFileSync } from 'node:fs';
import { connectRest, waitForState } from './connect-rest.ts';
import { compose, ROOT, sleep } from './target.ts';

/** The generated connector config, as committed (connect/sample.json). */
export function generatedConfig(service = 'sample'): Record<string, string> {
  return JSON.parse(readFileSync(`${ROOT}connect/${service}.json`, 'utf8')) as Record<string, string>;
}

/** PUT /connectors/<name>/config with a JSON body, through curl in the connect container. */
export function putConfig(name: string, config: Record<string, string>): number {
  const r = compose([
    'exec', '-T', 'connect', 'curl', '-s', '-o', '/dev/null', '-w', '%{http_code}', '-X', 'PUT',
    '-H', 'Content-Type: application/json', '--data-binary', '@-', `http://localhost:8083/connectors/${name}/config`,
  ], JSON.stringify(config));
  return Number(r.stdout);
}

/** Waits for RUNNING, restarting a FAILED task once a second (a Postgres restart can fail it). */
export async function ensureRunning(name: string, timeoutMs = 120_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      await waitForState(name, 'RUNNING', 8_000);
      return;
    } catch {
      const { code, body } = connectRest('GET', `/connectors/${name}/status`);
      if (code === 200 && body.includes('"FAILED"')) connectRest('POST', `/connectors/${name}/restart?includeTasks=true&onlyFailed=true`);
      await sleep(1000);
    }
  }
  await waitForState(name, 'RUNNING', 1_000);
}
