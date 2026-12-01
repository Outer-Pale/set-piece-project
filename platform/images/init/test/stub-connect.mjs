// A stub of Kafka Connect's REST API for connector-up.sh tests (plan 04-04). No Docker.
import { createServer } from 'node:http';

/**
 * opts: upAfterMs (GET / answers 503 until then), putStatus, putBody,
 * statuses (array of /status bodies; the last one repeats).
 */
export async function startStub(opts = {}) {
  const { upAfterMs = 0, putStatus = 201, putBody = '{}', statuses = [] } = opts;
  const started = Date.now();
  const seen = { puts: [], restarts: [], gets: 0, statusCalls: 0 };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://stub');
    const send = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    if (req.method === 'GET' && url.pathname === '/') {
      seen.gets += 1;
      if (Date.now() - started < upAfterMs) return send(503, { message: 'starting' });
      return send(200, { version: 'stub' });
    }
    if (req.method === 'PUT' && /^\/connectors\/[^/]+\/config$/.test(url.pathname)) {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        seen.puts.push({ path: url.pathname, body: Buffer.concat(chunks) });
        send(putStatus, putBody);
      });
      return;
    }
    if (req.method === 'GET' && /^\/connectors\/[^/]+\/status$/.test(url.pathname)) {
      const i = Math.min(seen.statusCalls, statuses.length - 1);
      seen.statusCalls += 1;
      return send(200, statuses[i]);
    }
    if (req.method === 'POST' && /^\/connectors\/[^/]+\/restart$/.test(url.pathname)) {
      seen.restarts.push(url.pathname + url.search);
      return send(202, {});
    }
    send(404, { message: 'not found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    seen,
    close: () => new Promise((r) => server.close(r)),
  };
}

export const status = (connector, tasks) => ({
  name: 'c',
  connector: { state: connector, worker_id: 'w' },
  tasks: tasks.map((state, id) => ({ id, state, worker_id: 'w' })),
});
