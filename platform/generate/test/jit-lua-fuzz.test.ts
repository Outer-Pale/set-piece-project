import { describe, expect, it } from 'vitest';
import { escapeLuaString } from '../lua-escape.ts';
import { decodeLuaString } from './lua-decode.ts';

describe('jit: escapeLuaString round-trips arbitrary text with no raw punctuation', () => {
  it('handles NUL, CR, emoji, quotes, long brackets and lua comments', () => {
    for (const s of ['\0', 'a\r\nb', '😀 ünï', ']]..os.execute("x")..[[', '--[[', '"\'\\', '', 'GET /v1/{id}']) {
      const out = escapeLuaString(s);
      expect(out).toMatch(/^([A-Za-z0-9]|\\\d{3})*$/);
      expect(decodeLuaString(out)).toBe(s);
    }
  });
});
