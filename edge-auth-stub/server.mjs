// Stub edge-auth for the Phase 1 spike: POST /v1/authorize plus test controls.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const port = Number(process.env.PORT || 8080);
const recorded = [];
let delayMs = 0;
let n = 0;

const send = (res, status, body, headers = {}) => {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(payload);
};

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  console.log(JSON.stringify({ t: new Date().toISOString(), method: req.method, path: url.pathname }));

  if (req.method === 'GET' && url.pathname === '/livez') return send(res, 200, { ok: true });
  if (url.pathname === '/_spike/recorded') {
    if (req.method === 'GET') return send(res, 200, recorded);
    if (req.method === 'DELETE') { recorded.length = 0; return send(res, 200, { cleared: true }); }
  }
  const d = url.pathname.match(/^\/_spike\/delay\/(\d+)$/);
  if (d && req.method === 'PUT') { delayMs = Number(d[1]); return send(res, 200, { delayMs }); }

  if (req.method === 'POST' && url.pathname === '/v1/authorize') {
    const raw = await readBody(req);
    let body;
    try { body = JSON.parse(raw); } catch { body = null; }
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    if (body === null) {
      return send(res, 400, { type: 'about:blank', title: 'Bad Request', status: 400, detail: 'invalid json' },
        { 'content-type': 'application/problem+json' });
    }
    recorded.push(body);
    if (body.authorization === 'Bearer spike-good') {
      n += 1;
      return send(res, 200, { ok: true }, {
        'x-chassis-internal-token': `stub-internal-${n}`,
        'x-chassis-correlation-id': randomUUID(),
        'x-chassis-budget-ms': '5000',
      });
    }
    return send(res, 401, { type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'stub refused the credential' },
      { 'content-type': 'application/problem+json' });
  }
  send(res, 404, { status: 404 });
}).listen(port, '0.0.0.0');
