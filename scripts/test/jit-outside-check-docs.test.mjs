// The outside check's steps (docs/coolify.md) name a keyword and an address that someone types into another site, so
// nothing here fails when they go stale: the keyword must be the one scripts/coolify-check finds in the real sign-in
// page, and the links between the alert documents must lead somewhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
if (!/^## The outside check$/m.test(read('docs/coolify.md'))) process.exit(77);

const anchors = (text) => [...text.matchAll(/^#+ (.*)$/gm)].map(([, h]) => h.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-'));

test('jit-outside-check-docs: the steps use the keyword and address CI checks, and the alert documents link to each other', () => {
  const section = read('docs/coolify.md').split(/^## /m).find((s) => s.startsWith('The outside check\n'));
  const keyword = /^\s*\| Keyword \| `([^`]+)`/m.exec(section)?.[1];
  assert.ok(keyword, 'the steps name no keyword');
  const check = read('scripts/coolify-check').split('\n').filter((l) => !/^\s*#/.test(l));
  assert.ok(check.some((l) => l.includes('grep') && l.includes(keyword)), `scripts/coolify-check does not look for ${keyword} in the page`);
  const path = /^\s*\| URL \| `https:\/\/[^/`]+(\/[^`]*)`/m.exec(section)?.[1];
  assert.ok(path && check.some((l) => l.includes(path)), `scripts/coolify-check does not open ${path}`);

  for (const file of ['docs/coolify.md', 'docs/process/alerts.md']) {
    for (const [, link] of read(file).matchAll(/\]\((?!https?:)([^)\s]+)\)/g)) {
      const [target, anchor] = link.split('#');
      const to = target ? join(dirname(file), target) : file;
      assert.ok(existsSync(join(ROOT, to)), `${file} links to ${link}, which does not exist`);
      if (anchor) assert.ok(anchors(read(to)).includes(anchor), `${file} links to ${link}, which has no such heading`);
    }
  }
});
