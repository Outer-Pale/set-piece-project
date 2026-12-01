import { emitJson } from './emit.ts';
import { routeKey, servedRoutes, type Declarations } from './inputs.ts';

/** edge-auth/clients.json, route part: one key per Kong-served route, equal to the route string in its Lua. */
export function buildClients(declarations: Declarations[]): string {
  const routes: Record<string, { service: string; timeoutMs: number; callers: string }> = {};
  for (const d of declarations) {
    for (const r of servedRoutes(d)) {
      const key = routeKey(r);
      if (key in routes) throw new Error(`route "${key}" is declared by more than one service`);
      routes[key] = { service: d.service.name, timeoutMs: r.timeoutMs, callers: r.callers };
    }
  }
  return emitJson({ schemaVersion: 1, routes });
}
