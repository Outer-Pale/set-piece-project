import { defineConfig } from "vitest/config";

// `local` is the two-process edge-auth to sample test, which needs nothing running. `authz` is the CI authz job's files
// (plan 05-28): they share one stand-in stack (platform/chain/ci) and one Kafka consumer group per service, so they run one
// file at a time, after the global setup has migrated the services and started their connectors.
export default defineConfig({
  test: {
    projects: [
      { test: { name: "local", include: ["edge-to-sample.test.ts"] } },
      {
        test: {
          name: "authz",
          include: ["authz/*.test.ts"],
          fileParallelism: false,
          globalSetup: ["authz/harness.ts"],
          testTimeout: 90_000,
          hookTimeout: 240_000,
        },
      },
    ],
  },
});
