// Requests every http(s) link cited in docs/chassis/adr and reports the ones that do not answer 2xx.
// Run from the repo root: node scripts/adr-links.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADR_DIR, REFERENCE_DIR, listMarkdown } from './adr-lib.mjs';

const TIMEOUT_MS = 20_000;
const CONCURRENCY = 8;
const URL_PATTERN = /https?:\/\/[^\s)<>\]"'`]+/g;

function collectLinks() {
  const links = new Map();
  for (const dir of [ADR_DIR, REFERENCE_DIR]) {
    for (const name of listMarkdown(dir)) {
      for (const raw of readFileSync(join(dir, name), 'utf8').match(URL_PATTERN) ?? []) {
        const url = raw.replace(/[.,;:*]+$/, '');
        links.set(url, [...(links.get(url) ?? []), name]);
      }
    }
  }
  return links;
}

async function probe(url) {
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; adr-link-check)', accept: 'text/html,*/*' },
    });
    await response.body?.cancel();
    return response.ok ? null : `HTTP ${response.status}`;
  } catch (error) {
    return error.cause?.code ?? error.name;
  }
}

const links = collectLinks();
const queue = [...links.keys()];
const failures = [];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      const problem = await probe(url);
      if (problem) failures.push(`${problem}\t${url}\t(${[...new Set(links.get(url))].join(', ')})`);
    }
  }),
);

console.log(`${links.size} distinct links checked, ${failures.length} did not answer 2xx.`);
if (failures.length > 0) {
  console.log(failures.sort().join('\n'));
  process.exit(1);
}
