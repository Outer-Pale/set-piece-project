import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { ROOT } from '../src/target.ts';

const load = (path: string) => parse(readFileSync(`${ROOT}${path}`, 'utf8')) as { services: { postgres: { command: string[] } } };

describe('slot-test override', () => {
  // 04-17's override restates the base Postgres command whole (Compose replaces a command list). It must equal
  // the base command with only max_slot_wal_keep_size changed, or the slot test runs a different Postgres.
  it('slot-override-matches-base-command', () => {
    const base = load('platform/chain/ci/compose.chain.yaml').services.postgres.command;
    const override = load('platform/chain/overrides/slot-test.yaml').services.postgres.command;
    expect(override.length).toBe(base.length);
    const diff = base.flatMap((arg, i) => (arg === override[i] ? [] : [[arg, override[i]]]));
    expect(diff).toEqual([['max_slot_wal_keep_size=10GB', 'max_slot_wal_keep_size=64MB']]);
  });
});
