// Stand-in for edge-auth (POST /v1/authorize: 200 with the three edge headers) and for every upstream (echoes the request
// headers as JSON), so edge-echo.sh can see what a service receives through the generated kong/kong.yaml.
import { createServer } from 'node:http';

createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url === '/readyz') return res.writeHead(200).end('ok');
    if (req.url === '/v1/authorize') {
      const b = JSON.parse(body || '{}');
      if (!b.authorization) return res.writeHead(401, { 'content-type': 'application/problem+json' }).end('{"status":401,"instance":"/v1/authorize"}');
      return res.writeHead(200, { 'x-chassis-internal-token': 'INTERNAL', 'x-chassis-correlation-id': 'CORR', 'x-chassis-budget-ms': '15000' }).end();
    }
    // Two cookies, as Keycloak sets: Kong's own call for a password reset must hand on both.
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': ['a=1', 'b=2'] });
    res.end(JSON.stringify({ headers: req.headers, method: req.method, url: req.url, body }));
  });
}).listen(8080);
