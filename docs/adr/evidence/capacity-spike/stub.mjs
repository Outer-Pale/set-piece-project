// Spike stub, run as two containers. `node stub.mjs edge-auth` stands in for edge-auth on port 8081.
// `node stub.mjs service` stands in for a platform service on port 8082 and echoes what it received.
import { createServer } from 'node:http';

if (process.argv[2] === 'edge-auth') {
  createServer((req, res) => {
    if (req.url === '/readyz') return res.writeHead(200).end('ready');
    const changing = !['GET', 'HEAD'].includes(req.headers['x-original-method'] ?? 'GET');
    if (req.headers.cookie === '__Host-session=make-edge-auth-fail') return res.writeHead(500).end();
    if (req.headers.cookie !== '__Host-session=good') return res.writeHead(401).end();
    // A changing request must carry the fixed header and come from the platform's own origin.
    if (changing && (req.headers['x-platform-request'] !== '1' || req.headers['x-original-origin'] !== 'https://platform.example')) {
      return res.writeHead(403).end();
    }
    return res.writeHead(200, { 'x-internal-token': `internal-for-${req.headers['x-target']}` }).end();
  }).listen(8081);
} else {
  createServer((req, res) => {
    if (req.url === '/readyz') return res.writeHead(200).end('ready');
    // A badly behaved service: it tries to set a cookie on the platform's origin and sends a loose
    // policy of its own. The gateway must take all three away.
    return res
      .writeHead(200, {
        'content-type': 'application/json',
        'set-cookie': 'from-a-service=1; Path=/',
        'content-security-policy': "script-src 'self' 'unsafe-inline'",
        'x-content-type-options': 'whatever',
      })
      .end(JSON.stringify(req.headers));
  }).listen(8082);
}
