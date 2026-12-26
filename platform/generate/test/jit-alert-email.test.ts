import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');
const read = (p: string): string => readFileSync(join(root, p), 'utf8');
type Secret = string | { source: string; target?: string };
type Service = { networks?: string[]; secrets?: Secret[]; environment?: Record<string, string>; volumes?: string[]; command?: string[] };
type Compose = { services: Record<string, Service>; networks: Record<string, { internal?: boolean } | null>; secrets: Record<string, { file?: string }> };
type Rule = { title: string; isPaused?: boolean; noDataState?: string; notification_settings?: unknown; annotations?: Record<string, string> };
type Policy = { receiver: string; routes?: unknown[]; mute_time_intervals?: unknown[] };
type Email = { contactPoints: { name: string; receivers: { type: string; disableResolveMessage?: boolean }[] }[]; policies: Policy[] };

const files = ['compose.base.yaml', 'compose.coolify.yaml'];

describe.skipIf(!existsSync(join(root, 'grafana/alerting/email.yaml')))('jit: alerts by email', () => {
  it.each(files)('jit-alert-email-wiring: %s gives Grafana the files it reads, the account Keycloak uses, and a way out', (file) => {
    const doc = parse(read(file)) as Compose;
    const lgtm = doc.services['otel-lgtm']!;

    // Grafana does not start when a $__file{} is missing, and an unmounted script or contact point is silent or fatal.
    const mounted = (lgtm.secrets ?? []).map((s) => (typeof s === 'string' ? `/run/secrets/${s}` : (s.target ?? `/run/secrets/${s.source}`)));
    const wanted = [...read('grafana/custom.ini').matchAll(/^[^;#\n]*\$__file\{([^}]+)\}/gm)].map((m) => m[1]!);
    expect(wanted).toContain('/run/secrets/smtp_password');
    for (const f of wanted) expect(mounted).toContain(f);
    const binds = Object.fromEntries((lgtm.volumes ?? []).map((v) => v.split(':')).map(([from, to]) => [to!, from!]));
    expect(binds[lgtm.command!.at(-1)!]).toBe('./grafana/start.sh');
    expect(binds['/otel-lgtm/grafana/conf/provisioning/alerting/email.yaml']).toBe('./grafana/alerting/email.yaml');

    // One account: the same operator variables, with the same defaults, as the realm import.
    const pick = (s: Service) => Object.fromEntries(['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_FROM'].map((k) => [k, s.environment?.[k]]));
    expect(Object.values(pick(lgtm))).not.toContain(undefined);
    expect(pick(lgtm)).toEqual(pick(doc.services['keycloak-init']!));

    // The mail network is Keycloak's alone, so Grafana needs another that leaves the host.
    expect(lgtm.networks).not.toContain('mail');
    expect(lgtm.networks!.some((n) => !doc.networks[n]?.internal)).toBe(true);
  });

  it('jit-alert-email-every-rule: every rule reaches the email contact point, says when it clears, and links to its own steps', () => {
    const email = parse(read('grafana/alerting/email.yaml')) as Email;
    expect(email.policies).toHaveLength(1);
    const policy = email.policies[0]!;
    // Nothing routes some alerts elsewhere or mutes them.
    expect(policy.routes ?? []).toEqual([]);
    expect(policy.mute_time_intervals ?? []).toEqual([]);
    const point = email.contactPoints.find((c) => c.name === policy.receiver);
    expect(point?.receivers.map((r) => r.type)).toEqual(['email']);
    expect(point!.receivers[0]!.disableResolveMessage ?? false).toBe(false);

    const rules = (parse(read('grafana/alerting/setpiece.yaml')) as { groups: { rules: Rule[] }[] }).groups.flatMap((g) => g.rules);
    expect(rules.length).toBeGreaterThan(0);
    const headings = [...read('docs/process/alerts.md').matchAll(/^## (.*)$/gm)].map((m) => m[1]!);
    for (const rule of rules) {
      expect(rule.notification_settings, rule.title).toBeUndefined();
      expect(rule.isPaused ?? false, rule.title).toBe(false);
      expect(rule.noDataState, `${rule.title} would email whenever its query is empty, which is its healthy state`).toBe('OK');
      expect(headings, rule.title).toContain(rule.title);
      const anchor = rule.title.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-');
      expect(rule.annotations?.runbook_url, rule.title).toMatch(new RegExp(`/docs/process/alerts\\.md#${anchor}$`));
    }
  });
});
