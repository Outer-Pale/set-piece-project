import { defineConfig } from 'vitest/config';

// Every file shares one running stack (Postgres, Kafka, Connect, one connector), so files run one at a time.
// `ci` is the connector-level files, run in Actions against platform/chain/ci. `host` is every file, run on
// harry-msi-server by plan 04-28 with CHAIN_TARGET=host.
const shared = { fileParallelism: false, testTimeout: 180_000, hookTimeout: 180_000 };

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          ...shared,
          name: 'ci',
          include: [
            'test/base-command.test.ts', 'test/foreign-topic.test.ts', 'test/headers.test.ts', 'test/rollback.test.ts',
            'test/unique-index.test.ts', 'test/principals.test.ts', 'test/kafka-init.test.ts',
            'test/heartbeat.test.ts', 'test/slot-recovery.test.ts', 'test/payload-shapes.test.ts',
          ],
        },
      },
      { test: { ...shared, name: 'host', include: ['test/**/*.test.ts'], setupFiles: ['test/host/kong-ready.ts'] } },
    ],
  },
});
