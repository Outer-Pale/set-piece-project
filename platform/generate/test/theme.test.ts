import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');
const read = (p: string): string => readFileSync(join(root, p), 'utf8');

describe("Keycloak's Setpiece theme (plan 1.10)", () => {
  // Keycloak serves its own pages, with no error, when a realm names a theme it can't find.
  it.each(['compose.base.yaml', 'compose.coolify.yaml'])('%s mounts it under the name both realms use', (file) => {
    const { keycloak } = (parse(read(file)) as { services: Record<string, { volumes?: string[] }> }).services;
    for (const f of ['keycloak/realm.json', 'keycloak/realm.test.json']) {
      const realm = JSON.parse(read(f)) as { loginTheme: string; emailTheme: string };
      expect(realm.emailTheme).toBe(realm.loginTheme);
      expect(keycloak!.volumes).toContain(`./keycloak/theme:/opt/keycloak/themes/${realm.loginTheme}:ro`);
    }
  });

  it('gives Keycloak and the alpha helper the same contact, empty unless set', () => {
    const { services } = parse(read('compose.coolify.yaml')) as { services: Record<string, { environment?: Record<string, string> }> };
    expect(services.keycloak!.environment!.SUPPORT_CONTACT).toBe('${SUPPORT_CONTACT:-}');
    expect(services.session!.environment!.SUPPORT_CONTACT).toBe('${SUPPORT_CONTACT:-}');
  });

  // In a Java message format a single apostrophe vanishes and stops {0} being filled in.
  it.each(['login', 'email'])('writes every apostrophe in the %s words twice', (type) => {
    const words = read(`keycloak/theme/${type}/messages/messages_en.properties`).split('\n').filter((l) => l !== '' && !l.startsWith('#'));
    expect(words.length).toBeGreaterThan(0);
    expect(words.filter((l) => l.replaceAll("''", '').includes("'"))).toEqual([]);
  });
});
