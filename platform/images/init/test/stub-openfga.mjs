// A stub of OpenFGA's store and model routes for fga-init.sh tests (plan 05-18). In memory, no Docker.
import { createServer } from 'node:http';

/**
 * opts: key (required Bearer key), stores ([{id,name}]), pageSize (stores per page),
 * models ({[storeId]: [model]}, oldest first).
 * seen: storeCreates, modelWrites, authFailures, requests.
 */
export async function startStub(opts = {}) {
  const { key = 'test-key', pageSize = 100 } = opts;
  const stores = [...(opts.stores ?? [])];
  const models = new Map(Object.entries(opts.models ?? {}).map(([k, v]) => [k, [...v]]));
  const seen = { storeCreates: 0, modelWrites: 0, authFailures: 0, requests: [] };
  let nextStore = stores.length;
  let nextModel = 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://stub');
    const send = (code, body) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    seen.requests.push(`${req.method} ${url.pathname}`);
    if (req.headers.authorization !== `Bearer ${key}`) {
      seen.authFailures += 1;
      return send(401, { code: 'unauthenticated' });
    }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
      if (req.method === 'GET' && url.pathname === '/stores') {
        const from = Number(url.searchParams.get('continuation_token') || 0);
        const page = stores.slice(from, from + pageSize);
        const more = from + pageSize < stores.length;
        return send(200, { stores: page, continuation_token: more ? String(from + pageSize) : '' });
      }
      if (req.method === 'POST' && url.pathname === '/stores') {
        seen.storeCreates += 1;
        const store = { id: `01STORE${++nextStore}`, name: body.name };
        stores.push(store);
        return send(201, store);
      }
      const m = /^\/stores\/([^/]+)\/authorization-models$/.exec(url.pathname);
      if (m && req.method === 'GET') {
        const list = models.get(m[1]) ?? [];
        return send(200, { authorization_models: list.length ? [list[list.length - 1]] : [], continuation_token: '' });
      }
      if (m && req.method === 'POST') {
        seen.modelWrites += 1;
        const model = { ...body, id: `01MODEL${++nextModel}` };
        models.set(m[1], [...(models.get(m[1]) ?? []), model]);
        return send(201, { authorization_model_id: model.id });
      }
      send(404, { code: 'not_found' });
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    seen,
    stores,
    models,
    close: () => new Promise((r) => server.close(r)),
  };
}
