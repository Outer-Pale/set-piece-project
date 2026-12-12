import { describe, expect, it } from 'vitest';
import { waitForId } from '../src/kafka-cli.ts';
import { exampleRow, insertSql } from '../src/outbox-row.ts';
import { psql } from '../src/psql.ts';

const ARRIVE_MS = 90_000;

// Skeleton review 03-07: with the payload expanded, Debezium inferred a Connect schema and wrote nulls, empty arrays,
// mixed arrays and number arrays back differently. The connector must deliver the body the publisher validated.
const SHAPES: Record<string, unknown> = {
  'null-field': { id: 'a', name: null, version: 1 },
  'empty-array': { id: 'a', tags: [] },
  'objects-of-different-keys': { items: [{ a: 1 }, { b: 'x' }] },
  'mixed-numbers': { nums: [1, 2.5] },
  'mixed-types': { mixed: [1, 'a'] },
  'empty-object': { meta: {} },
  nested: { deep: [[1, [2]], { x: [null] }] },
};

describe('connector: the body arrives as written', () => {
  for (const [name, payload] of Object.entries(SHAPES)) {
    it(`payload-shape-${name}`, async () => {
      const row = exampleRow({ payload });
      psql('sample_owner', 'sample', `${insertSql(row)};`);
      const records = await waitForId('ev.sample.example', 'svc-sample', row.id, ARRIVE_MS);
      const mine = records.filter((r) => r.headers.ce_id === row.id);
      expect(mine).toHaveLength(1);
      expect(JSON.parse(mine[0]!.value)).toEqual(payload);
    });
  }
});
