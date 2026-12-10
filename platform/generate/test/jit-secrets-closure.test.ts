import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { afterAll, describe, expect, it } from 'vitest';
import { generate, readInputs } from '../main.ts';
import { dbSecrets } from '../../../scripts/db-secrets.mjs';
import { kafkaSecrets } from '../../../scripts/kafka-secrets.mjs';
import { serviceSecrets } from '../../../scripts/service-secrets.mjs';

// scripts/secrets-init writes the per-service secrets (db-secrets.mjs, kafka-secrets.mjs) before any container starts.
// Phase 4's generated compose.services.yaml adds `<db>_cdc` for Connect and `svc-<name>` for kafka-init and the service.
// Every secret file the generated file names must be one secrets-init writes, or Compose cannot start Connect, and with it
// every events service. The outbox is a table in the service's own database (ROADMAP Phase 4), so a service that declares
// events without a database either is refused by the generator or still gets every secret it needs.
const repoRoot = join(import.meta.dirname, '../../..');
const work = mkdtempSync(join(tmpdir(), 'jit-secrets-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

function missingSecrets(name: string, declarations: { path: string; text: string }[]): string[] | 'refused' {
  let files: Map<string, string>;
  try {
    files = generate({ ...readInputs(repoRoot), declarations });
  } catch {
    return 'refused';
  }
  const root = join(work, name);
  for (const d of declarations) {
    const dir = join(root, d.path, '..');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, d.path), d.text);
  }
  const secrets = join(root, 'secrets');
  dbSecrets({ secrets, root });
  kafkaSecrets({ secrets, root });
  serviceSecrets({ secrets, root });
  // secrets-init also writes every entry of platform/secrets.base.yaml (certificates as <name>.crt and <name>.key).
  for (const [k, kind] of Object.entries((parse(readFileSync(join(repoRoot, 'platform/secrets.base.yaml'), 'utf8')) as { secrets: Record<string, string> }).secrets)) {
    for (const f of kind === 'certificate' ? [`${k}.crt`, `${k}.key`] : [k]) writeFileSync(join(secrets, f), '');
  }
  const doc = parse(files.get('compose.services.yaml')!) as { secrets?: Record<string, { file?: string }> };
  return Object.entries(doc.secrets ?? {})
    .map(([, v]) => v.file)
    .filter((f): f is string => typeof f === 'string' && f.startsWith('./secrets/'))
    .filter((f) => !existsSync(join(root, f)));
}

describe('jit: secrets-init writes every secret the generated compose file names', () => {
  const committed = readInputs(repoRoot).declarations ?? [];

  it('for the committed contracts', () => {
    expect(missingSecrets('committed', committed)).toEqual([]);
  });

  it('for a service that declares events but no database', () => {
    const files = committed.map((f) => {
      if (!f.path.includes('sample-sink')) return f;
      const d = JSON.parse(f.text);
      delete d.database;
      return { path: f.path, text: JSON.stringify(d) };
    });
    expect(JSON.parse(files.find((f) => f.path.includes('sample-sink'))!.text).events).toBeDefined();
    const r = missingSecrets('no-db', files);
    if (r !== 'refused') expect(r).toEqual([]);
  });
});
