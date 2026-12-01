import { describe, expect, it } from 'vitest';
import { dbName } from '../db-name.ts';

describe('dbName', () => {
  it('keeps a plain name', () => expect(dbName('sample')).toBe('sample'));
  it('turns every hyphen into an underscore', () => expect(dbName('sample-peer')).toBe('sample_peer'));
});
