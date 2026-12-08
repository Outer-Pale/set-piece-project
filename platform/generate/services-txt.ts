import { parse } from 'yaml';

type ComposeService = { restart?: unknown; depends_on?: unknown };

/** Names other services wait on with `condition: service_completed_successfully`. */
function completedDependencies(services: Record<string, ComposeService>): Set<string> {
  const names = new Set<string>();
  for (const svc of Object.values(services)) {
    const deps = svc.depends_on;
    if (deps === null || typeof deps !== 'object' || Array.isArray(deps)) continue;
    for (const [name, spec] of Object.entries(deps as Record<string, { condition?: unknown }>)) {
      if (spec?.condition === 'service_completed_successfully') names.add(name);
    }
  }
  return names;
}

/**
 * P-7, REQ-5.14: the long-running services `scripts/up` waits on. Every service in the given Compose
 * files, minus one-shot containers (`restart: "no"`, or waited on as `service_completed_successfully`),
 * sorted, one per line.
 */
export function buildServicesTxt(...composeYaml: string[]): string {
  const services: Record<string, ComposeService> = {};
  for (const text of composeYaml) Object.assign(services, (parse(text) as { services?: Record<string, ComposeService> })?.services ?? {});
  const oneShot = completedDependencies(services);
  const names = Object.entries(services)
    .filter(([name, svc]) => svc.restart !== 'no' && !oneShot.has(name))
    .map(([name]) => name)
    .sort();
  return `${names.join('\n')}\n`;
}
