import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');
const read = (p: string): string => readFileSync(join(root, p), 'utf8');
type Secret = string | { source: string; target?: string };
type Service = { networks?: string[] | Record<string, unknown>; network_mode?: string; ports?: unknown[]; secrets?: Secret[]; environment?: Record<string, string> };
type Compose = { services: Record<string, Service>; networks?: Record<string, { internal?: boolean } | null>; secrets?: Record<string, { file?: string }> };
const compose = (p: string): Compose => parse(read(p)) as Compose;

describe('jit: the email password reaches Keycloak', () => {
  // Keycloak's file vault reads ${vault.<key>} from <vault dir>/<realm>_<key>, doubling underscores inside each part.
  // Nothing fails at start when the names differ: the first email does.
  it.each(['compose.base.yaml', 'compose.coolify.yaml'])('%s mounts the supplied secret at the file each realm names', (file) => {
    const doc = compose(file);
    const keycloak = doc.services.keycloak!;
    expect(keycloak.environment!.KC_VAULT).toBe('file');
    const mounts = (keycloak.secrets ?? []).filter((s): s is { source: string; target: string } => typeof s !== 'string' && s.source === 'smtp_password');
    expect(mounts).toHaveLength(1);
    for (const f of ['keycloak/realm.json', 'keycloak/realm.test.json']) {
      const realm = JSON.parse(read(f)) as { realm: string; smtpServer: { password: string } };
      const key = /^\$\{vault\.([^}]+)\}$/.exec(realm.smtpServer.password)?.[1];
      expect(key).toBeDefined();
      const name = [realm.realm, key!].map((s) => s.replaceAll('_', '__')).join('_');
      expect(mounts[0]!.target).toBe(`${keycloak.environment!.KC_VAULT_DIR}/${name}`);
    }
    // The name scripts/secret-set takes and scripts/up watches is the file Compose mounts.
    const kinds = (parse(read('platform/secrets.base.yaml')) as { secrets: Record<string, string> }).secrets;
    expect(kinds.smtp_password).toBe('supplied');
    expect(doc.secrets!.smtp_password!.file).toBe('./secrets/smtp_password');
  });
});

describe('jit: the outgoing mail network', () => {
  it('has a way out and only Keycloak on it, in every Compose file, and Keycloak stays on idp', () => {
    for (const file of ['compose.base.yaml', 'compose.coolify.yaml']) {
      const doc = compose(file);
      expect(Object.keys(doc.networks!)).toContain('mail');
      expect(doc.networks!.mail?.internal ?? false).toBe(false);
      expect(doc.networks!.idp?.internal).toBe(true);
      const kc = doc.services.keycloak!;
      expect([...(kc.networks as string[])].sort()).toEqual(['idp', 'mail']);
      expect(kc.ports ?? []).toEqual([]);
    }
    for (const file of ['compose.base.yaml', 'compose.services.yaml', 'compose.dev.yaml', 'spike/compose.spike.yaml', 'compose.coolify.yaml']) {
      const on = Object.entries(compose(file).services ?? {})
        .filter(([, s]) => (Array.isArray(s?.networks) ? s.networks : Object.keys(s?.networks ?? {})).includes('mail') || s?.network_mode === 'service:keycloak')
        .map(([n]) => n);
      expect(on.filter((n) => n !== 'keycloak'), file).toEqual([]);
    }
  });
});
