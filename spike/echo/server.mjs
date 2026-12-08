// Echo upstream for the Phase 1 spike. Returns the headers it received verbatim.
import { createServer } from 'node:http';

const port = Number(process.env.PORT || 8080);
let ready = true;
let fail = false;
let probes = 0; // GET /readyz count, so a K-2 failure shows whether Kong's active checker ran

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && url.pathname === '/readyz') { probes += 1; return json(ready ? 200 : 503, { ready }); }
  if (req.method === 'GET' && url.pathname === '/_spike/probes') return json(200, { probes });
  const r = url.pathname.match(/^\/_spike\/ready\/(true|false)$/);
  if (r && req.method === 'PUT') { ready = r[1] === 'true'; return json(200, { ready }); }
  const f = url.pathname.match(/^\/_spike\/fail\/(true|false)$/);
  if (f && req.method === 'PUT') { fail = f[1] === 'true'; return json(200, { fail }); }
  if (fail) return json(500, { fail: true });
  json(200, { target: process.env.TARGET_NAME, method: req.method, path: url.pathname, headers: req.headers });
}).listen(port, '0.0.0.0');
