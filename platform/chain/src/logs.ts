import { compose, sleep } from './target.ts';

// Loki is read through `scripts/compose exec` on the observability container (design-checkpoint 4.12), because no port is
// published to the host. The names are settings so plan 04-29 can match the real stack.
const env = (name: string, fallback: string): string => process.env[name] ?? fallback;

/** Matches a service's log stream; `{service}` is replaced. Reconcile against the real Collector labels on the host. */
// Phase 1's stack ships the lines through fluentd, so Loki's service_name label is not the service: select every stream
// and match the line's own "service" field, as scripts/service-check does (plan 04-29).
const selector = (service: string) =>
  env('CHAIN_LOGS_SELECTOR', '{service_name=~".+"} |= `"service":"{service}"`').replaceAll('{service}', service);

export interface LogQuery {
  service: string;
  /** A stable code such as `chassis.events.sender_mismatch`. Logs carry ids and codes, never payloads. */
  code: string;
  /** Epoch milliseconds: only lines at or after this are looked at. */
  since: number;
}

/** The Loki entries ([nanosecond timestamp, line]) of `service` containing `code` from `startMs` on. */
function lokiEntries(q: LogQuery, startMs: number): [string, string][] {
  const container = env('CHAIN_LOGS_CONTAINER', 'otel-lgtm');
  const url = env('CHAIN_LOGS_URL', 'http://localhost:3100');
  const r = compose([
    'exec', '-T', container, 'curl', '-sS', '-G', `${url}/loki/api/v1/query_range`,
    '--data-urlencode', `query=${selector(q.service)} |= "${q.code}"`,
    // Loki stores these lines at whole seconds (the fluentd driver's time), so a line from the same second as `startMs`
    // sorts before it: start at the second.
    '--data-urlencode', `start=${Math.floor(startMs / 1000) * 1000}000000`,
    '--data-urlencode', 'limit=100',
  ]);
  if (r.status !== 0) throw new Error(`Loki query failed (${r.status}): ${r.stderr.trim().slice(-300)}`);
  const body = JSON.parse(r.stdout) as { data?: { result?: { values: [string, string][] }[] } };
  return (body.data?.result ?? []).flatMap((s) => s.values);
}

/** The log lines of `service` containing `code` since the given time. Empty when there are none; throws when Loki cannot be asked. */
export function findLogLines(q: LogQuery): string[] {
  return lokiEntries(q, q.since).map((v) => v[1]);
}

/** Waits for a log line with the code; logs reach Loki after a delay (Collector batching), so this polls. */
export async function waitForLogCode(q: LogQuery, timeoutMs = 90_000): Promise<string[]> {
  const deadline = Date.now() + timeoutMs;
  let last: string[] = [];
  while (Date.now() < deadline) {
    last = findLogLines(q);
    if (last.length > 0) return last;
    await sleep(2000);
  }
  // What Loki holds for the code over the last hour, so a failure says whether the line is late, early or missing.
  const seen = lokiEntries(q, Date.now() - 3_600_000).map(([ns]) => new Date(Number(BigInt(ns) / 1_000_000n)).toISOString());
  throw new Error(
    `no ${q.service} log line with ${q.code} within ${timeoutMs} ms (since ${new Date(q.since).toISOString()}; ` +
      `Loki now holds ${seen.length} such line(s) over the last hour${seen.length > 0 ? `, at ${seen.join(', ')}` : ''})`,
  );
}
