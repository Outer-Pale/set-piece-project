import { emitJson } from './emit.ts';
import type { Declarations } from './inputs.ts';
import type { Tenants } from './tenants.ts';

/** Where the index is written, and where every service reads it (chassis-core's PLATFORM_INDEX_PATH; D-23). */
export const PLATFORM_INDEX_FILE = 'platform/index.json';
export const PLATFORM_INDEX_MOUNT = '/etc/chassis/platform/index.json';

/**
 * platform/index.json (D-23, design-checkpoint 4.10 "Every service's platform context"): the tenant ids, the senders
 * each service accepts commands from, and the owned types (empty until Phase 5). Same shape as chassis-core's
 * `PlatformIndex`. A sender naming no declared service is refused: the consumer's sender check would otherwise trust a
 * name nobody owns (T-04-43).
 */
export function buildPlatformIndex(declarations: Declarations[], tenants: Tenants): string {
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
  return emitJson({ tenants: tenants.tenants.map((t) => t.id), senders, ownedTypes: {} });
}
