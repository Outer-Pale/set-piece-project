import { compose, sleep } from './target.ts';

// Tempo is read through `scripts/compose exec` on the observability container, like logs.ts. Names are settings.
const env = (name: string, fallback: string): string => process.env[name] ?? fallback;

/** Every span name in a Tempo trace body, whatever the response shape (v1 `batches`, v2 `trace.resourceSpans`). */
export function spanNames(body: unknown): string[] {
  const names: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if (k === 'spans' && Array.isArray(v)) {
        for (const s of v) if (s && typeof s === 'object' && typeof (s as { name?: unknown }).name === 'string') names.push((s as { name: string }).name);
      }
      walk(v);
    }
  };
  walk(body);
  return names;
}

/** The span names Tempo holds for a trace id; empty while Tempo has not got it (404). */
export function traceSpanNames(traceId: string): string[] {
  const container = env('CHAIN_TRACES_CONTAINER', env('CHAIN_LOGS_CONTAINER', 'otel-lgtm'));
  const url = env('CHAIN_TRACES_URL', 'http://localhost:3200');
  const r = compose(['exec', '-T', container, 'curl', '-sS', '-w', '\n%{http_code}', `${url}/api/traces/${traceId}`]);
  if (r.status !== 0) throw new Error(`Tempo query failed (${r.status}): ${r.stderr.trim().slice(-300)}`);
  const i = r.stdout.lastIndexOf('\n');
  if (r.stdout.slice(i + 1).trim() !== '200') return [];
  return spanNames(JSON.parse(r.stdout.slice(0, i)));
}

/** Waits until the trace holds a span with this name. Traces reach Tempo after batching, so this polls. */
export async function waitForSpan(traceId: string, name: string, timeoutMs = 120_000): Promise<string[]> {
  const deadline = Date.now() + timeoutMs;
  let names: string[] = [];
  while (Date.now() < deadline) {
    names = traceSpanNames(traceId);
    if (names.includes(name)) return names;
    await sleep(3000);
  }
  throw new Error(`trace ${traceId} has no span named "${name}" within ${timeoutMs} ms (spans: ${[...new Set(names)].join(', ') || 'none'})`);
}
