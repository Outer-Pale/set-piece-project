import { compose, sleep } from './target.ts';

// Kafka Connect's REST API is reachable only from inside the data network, so calls go through curl in the
// connect container. Returns the HTTP status and body.
export function connectRest(method: string, path: string): { code: number; body: string } {
  const r = compose(['exec', '-T', 'connect', 'curl', '-s', '-o', '-', '-w', '\n%{http_code}', '-X', method, `http://localhost:8083${path}`]);
  if (r.status !== 0) throw new Error(`curl ${method} ${path} failed (${r.status}): ${r.stderr}`);
  const i = r.stdout.lastIndexOf('\n');
  return { code: Number(r.stdout.slice(i + 1)), body: r.stdout.slice(0, i) };
}

export async function waitForState(name: string, state: string, timeoutMs = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < deadline) {
    const { code, body } = connectRest('GET', `/connectors/${name}/status`);
    if (code === 200) {
      const s = JSON.parse(body) as { connector: { state: string }; tasks: { state: string }[] };
      last = `${s.connector.state} / ${s.tasks.map((t) => t.state).join(',') || 'no tasks'}`;
      if (s.connector.state === state && s.tasks.every((t) => t.state === state) && (state === 'STOPPED' || s.tasks.length > 0)) return;
    }
    await sleep(1000);
  }
  throw new Error(`connector ${name} not ${state} within ${timeoutMs} ms (last: ${last})`);
}
