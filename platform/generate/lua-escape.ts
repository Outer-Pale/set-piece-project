/** Route strings become Lua source in Kong's sandbox, so they are whitelisted and then escaped (RESEARCH Pitfall 7). */
export const ROUTE_TEMPLATE_RE = /^[A-Z]+ \/[A-Za-z0-9_\-/{}]*$/;

/** Stops the run, naming the template, when it is outside the whitelist. */
export function assertRouteTemplate(template: string): void {
  if (!ROUTE_TEMPLATE_RE.test(template)) {
    throw new Error(
      `route template ${JSON.stringify(template)} is outside the allowed set ${ROUTE_TEMPLATE_RE} and is never written into Lua`,
    );
  }
  const names = [...template.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]);
  const repeated = names.find((n, i) => names.indexOf(n) !== i);
  if (repeated !== undefined) {
    throw new Error(`route template ${JSON.stringify(template)} repeats the parameter {${repeated}}, which Kong cannot compile`);
  }
}

/** The body of a Lua double-quoted string: every non-alphanumeric byte (UTF-8) as a decimal escape `\ddd`. */
export function escapeLuaString(s: string): string {
  let out = '';
  for (const byte of Buffer.from(s, 'utf8')) {
    const c = String.fromCharCode(byte);
    out += /[A-Za-z0-9]/.test(c) ? c : `\\${String(byte).padStart(3, '0')}`;
  }
  return out;
}
