#!/usr/bin/env node
// Writes release.json for a platform release (plan 07-05; E09 spec REQ-07; design-checkpoint 4.10 "Deploy").
// It names every service image by digest, IMAGE_INIT, the commit and its tree id. A service with no image published
// since the previous release keeps the previous release's digest.
// Usage: node scripts/release-json.mjs --version <tag> --commit <sha> --tree <id> --published <dir> [--previous <release.json>] --out <file>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const imageRef = (name) => new RegExp(`^ghcr\\.io/outer-pale/${name}@sha256:[0-9a-f]{64}$`);

/** `sample-sink` -> `IMAGE_SAMPLE_SINK`, the variable the generated Compose file reads. */
export const envName = (service) => `IMAGE_${service.toUpperCase().replaceAll('-', '_')}`;

export function buildRelease({ version, commit, tree, services, published, previous, initImage }) {
  if (!imageRef('setpiece-init').test(initImage)) throw new Error(`IMAGE_INIT: ${initImage} is not ghcr.io/outer-pale/setpiece-init@sha256:<digest>`);
  const images = { IMAGE_INIT: initImage };
  for (const service of services) {
    const chosen = published[service] ?? previous?.images?.[envName(service)];
    if (chosen === undefined) throw new Error(`${service}: no published image and none in the previous release`);
    if (!imageRef(service).test(chosen)) throw new Error(`${service}: ${chosen} is not ghcr.io/outer-pale/${service}@sha256:<digest>`);
    images[envName(service)] = chosen;
  }
  const sorted = Object.fromEntries(Object.entries(images).sort(([a], [b]) => a.localeCompare(b)));
  return { version, commit, tree, images: sorted };
}

/** Reads the `image-<service>/image-ref.txt` folders that download-artifact leaves. */
export function readPublished(dir) {
  const published = {};
  for (const entry of readdirSync(dir)) {
    const file = join(dir, entry, 'image-ref.txt');
    if (entry.startsWith('image-') && existsSync(file)) published[entry.slice('image-'.length)] = readFileSync(file, 'utf8').trim();
  }
  return published;
}

/** Services are the folders under services/ that build an image. */
export const listServices = (root) => readdirSync(join(root, 'services')).filter((s) => existsSync(join(root, 'services', s, 'Dockerfile'))).sort();

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const need = (name) => arg(name) ?? (console.error(`release-json: --${name} is required`), process.exit(2));
  const pin = readFileSync(join(ROOT, 'platform/images/init/pin.env'), 'utf8').split('\n').find((l) => l.startsWith('IMAGE_INIT='));
  const previousFile = arg('previous');
  const release = buildRelease({
    version: need('version'),
    commit: need('commit'),
    tree: need('tree'),
    services: listServices(ROOT),
    published: readPublished(need('published')),
    previous: previousFile === undefined ? undefined : JSON.parse(readFileSync(previousFile, 'utf8')),
    initImage: (pin ?? '').slice('IMAGE_INIT='.length),
  });
  writeFileSync(need('out'), `${JSON.stringify(release, null, 2)}\n`);
  console.log(JSON.stringify(release.images, null, 2));
}
