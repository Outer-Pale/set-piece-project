import { emitJson } from './emit.ts';
import type { Declarations } from './inputs.ts';
import type { Tenants } from './tenants.ts';

/** Where the index is written, and where every service reads it (chassis-core's PLATFORM_INDEX_PATH; D-23). */
export const PLATFORM_INDEX_FILE = 'platform/index.json';
export const PLATFORM_INDEX_MOUNT = '/etc/chassis/platform/index.json';

/**
 * platform/index.json (D-23, design-checkpoint 4.10 "Every service's platform context"): the tenant ids, the senders
 * each service accepts commands from, and the owned types (D-20). Same shape as chassis-core's
 * `PlatformIndex`. A sender naming no declared service is refused: the consumer's sender check would otherwise trust a
 * name nobody owns (T-04-43).
 */
export function buildPlatformIndex(
  declarations: Declarations[],
  tenants: Tenants,
  ownedTypes: Record<string, string[]> = {},
): string {
  const known = new Set(declarations.map((d) => d.service.name));
  const senders: Record<string, string[]> = {};
  for (const d of declarations) {
    const from = d.events?.acceptsCommandsFrom ?? [];
    for (const s of from) {
      if (!known.has(s)) {
        throw new Error(`${d.service.name} accepts commands from "${s}", which is not a declared service (D-23); fix acceptsCommandsFrom`);
      }
    }
    if (from.length > 0) senders[d.service.name] = [...new Set(from)].sort();
  }
  // Pitfall 14: a service sending commands to permissions must be in its acceptsCommandsFrom, or its grants are dropped as forgeries.
  const permissions = declarations.find((d) => d.service.name === 'permissions');
  const unaccepted = declarations
    .filter((d) => d.service.name !== 'permissions' && (d.events?.commandTargets ?? []).includes('permissions'))
    .filter((d) => permissions === undefined || !(permissions.events?.acceptsCommandsFrom ?? []).includes(d.service.name))
    .map((d) => d.service.name);
  if (unaccepted.length > 0) {
    throw new Error(
      `${unaccepted.join(', ')} list permissions in events.commandTargets, but permissions' acceptsCommandsFrom does not name ${unaccepted.length === 1 ? 'it' : 'them'} (or permissions is not declared); their grants would be dropped as forgeries (Pitfall 14)`,
    );
  }
  const owned = checkOwnership(known, ownedTypes);
  for (const [type, service] of Object.entries(BASE_TYPE_OWNERS)) {
    if (declarations.some((d) => d.service.name === service && d.authz !== undefined)) owned[service] = [...(owned[service] ?? []), type].sort();
  }
  return emitJson({ tenants: tenants.tenants.map((t) => t.id), senders, ownedTypes: owned });
}

/** The base module's types with an owner (docs/designs/org-admin.md): `people` alone may set what a person is in an organisation. */
const BASE_TYPE_OWNERS = { tenant: 'people' };

const underscored = (service: string): string => service.replaceAll('-', '_');

/**
 * D-20, Pitfall 6: the owner of a type is the service whose underscore name is its longest matching prefix, and each type has
 * one module. A bare startsWith would let `sample` own `sample_sink_item`. Returns the lists sorted; throws every error at once.
 */
function checkOwnership(known: Set<string>, owned: Record<string, string[]>): Record<string, string[]> {
  const errors: string[] = [];
  const definedBy = new Map<string, string[]>();
  const out: Record<string, string[]> = {};
  for (const service of Object.keys(owned).sort()) {
    for (const type of owned[service]!) {
      definedBy.set(type, [...(definedBy.get(type) ?? []), service]);
      const prefix = [...known]
        .filter((s) => type === underscored(s) || type.startsWith(`${underscored(s)}_`))
        .sort((a, b) => b.length - a.length)[0];
      if (prefix !== service) {
        errors.push(
          `${service} defines type "${type}", whose longest matching service prefix is ${prefix === undefined ? 'none' : prefix}; a service's types start with its own name`,
        );
      }
    }
    out[service] = [...owned[service]!].sort();
  }
  for (const [type, services] of definedBy) {
    if (services.length > 1) errors.push(`type "${type}" is defined by more than one module: ${services.join(', ')}`);
  }
  if (errors.length > 0) throw new Error(`type ownership is invalid:\n- ${errors.join('\n- ')}`);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v.length > 0));
}
