import { emitJson } from './emit.ts';
import { routeKey, servedRoutes, type Declarations } from './inputs.ts';

/**
 * edge-auth/clients.json: the routes part (one key per Kong-served route, equal to the route string in its Lua)
 * and the calls part (per service, the sorted audiences it declares in `calls`; CONTEXT D-28).
 */
export function buildClients(declarations: Declarations[]): string {
  const routes: Record<string, { service: string; timeoutMs: number; callers: string }> = {};
  const calls: Record<string, string[]> = {};
  const known = new Set(declarations.map((d) => d.service.name));
  const errors: string[] = [];
  for (const d of declarations) {
    for (const r of servedRoutes(d)) {
      const key = routeKey(r);
      if (key in routes) throw new Error(`route "${key}" is declared by more than one service`);
      routes[key] = { service: d.service.name, timeoutMs: r.timeoutMs, callers: r.callers };
    }
    const audiences = [...new Set(d.calls)].sort();
    for (const a of audiences) {
      if (!known.has(a)) errors.push(`service "${d.service.name}" declares calls "${a}", which names no declared service`);
    }
    if (audiences.length > 0) calls[d.service.name] = audiences;
  }
  if (errors.length > 0) throw new Error(`calls are invalid:\n- ${errors.join('\n- ')}`);
  return emitJson({ schemaVersion: 1, routes, calls });
}
