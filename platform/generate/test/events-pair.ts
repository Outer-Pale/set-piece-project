import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DeclarationsFile } from '../inputs.ts';

const read = (n: string) => readFileSync(join(import.meta.dirname, `fixtures/events/${n}.json`), 'utf8');

/**
 * The events fixtures `sample` and `sample-peer`, as a pair `generate()` accepts: `sample` accepts commands from
 * `sample-peer` (D-23 needs it declared), and the peer's route path is made its own so the two do not collide in Kong.
 */
export function eventsPair(): DeclarationsFile[] {
  const peer = JSON.parse(read('sample-peer')) as { http: { routes: { path: string }[] } };
  for (const r of peer.http.routes) r.path = r.path.replace('/v1/examples/', '/v1/peers/');
  return [
    { path: 'sample.json', text: read('sample') },
    { path: 'sample-peer.json', text: JSON.stringify(peer) },
  ];
}
