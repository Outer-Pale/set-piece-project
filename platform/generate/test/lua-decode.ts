/** Test helper: reads a Lua double-quoted string body that holds only `\ddd` escapes and plain alphanumerics. */
export function decodeLuaString(body: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < body.length; ) {
    if (body[i] === '\\') {
      if (!/^\\\d{3}/.test(body.slice(i))) throw new Error(`not a \\ddd escape at ${i}: ${body}`);
      bytes.push(Number(body.slice(i + 1, i + 4)));
      i += 4;
    } else {
      bytes.push(body.charCodeAt(i));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/** Every `local ROUTE = "..."` constant in a Lua chunk, decoded. */
export function routeConstants(lua: string): string[] {
  return [...lua.matchAll(/local ROUTE = "([^"]*)"/g)].map((m) => decodeLuaString(m[1]!));
}
