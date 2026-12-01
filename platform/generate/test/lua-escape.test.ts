import { describe, expect, it } from 'vitest';
import { ROUTE_TEMPLATE_RE, assertRouteTemplate, escapeLuaString } from '../lua-escape.ts';
import { decodeLuaString } from './lua-decode.ts';

describe('escapeLuaString', () => {
  it('keeps alphanumerics and writes every other byte as \\ddd', () => {
    expect(escapeLuaString('GET /v1/{id}')).toBe('GET\\032\\047v1\\047\\123id\\125');
    expect(escapeLuaString('abcXYZ019')).toBe('abcXYZ019');
  });
  it('leaves no quote, backslash or raw punctuation in the output', () => {
    for (const hostile of ['GET /x"..os.exit()..', 'GET /x\\y', 'a\nb', 'é']) {
      const out = escapeLuaString(hostile);
      expect(out).toMatch(/^([A-Za-z0-9]|\\\d{3})*$/);
      expect(decodeLuaString(out)).toBe(hostile);
    }
  });
});

describe('route template whitelist', () => {
  it.each(['GET /v1/examples/{id}', 'POST /v1/a_b-c', 'GET /'])('accepts %s', (t) => {
    expect(ROUTE_TEMPLATE_RE.test(t)).toBe(true);
    expect(() => assertRouteTemplate(t)).not.toThrow();
  });
  it.each(['GET /x"..os.exit()..', 'GET /x\\y', 'GET /x y', 'get /x', 'GET x', 'GET /x\n', 'GET /a.b'])(
    'refuses %j with a named error',
    (t) => {
      expect(() => assertRouteTemplate(t)).toThrow(/outside the allowed set/);
    },
  );
});
