import { defineConfig } from "vitest/config";
import { HOST_SKIP_PATTERN, ON_HOST } from "./authz/target.ts";

// `local` is the two-process edge-auth to sample test, which needs nothing running. `authz` is the CI authz job's files
// (plan 05-28): they share one stand-in stack (platform/chain/ci) and one Kafka consumer group per service, so they run one
// file at a time, after the global setup has migrated the services and started their connectors. With AUTHZ_TARGET=host
// (scripts/authz-check, plan 05-30) the same files run against the real stack, minus target.ts HOST_SKIPS (reported skipped).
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
          ...(ON_HOST ? { testNamePattern: HOST_SKIP_PATTERN } : {}),
        },
      },
      // The S5 drill (plan 06-11): run only by scripts/failure-drill, one file and one phase at a time, against the stack.
      { test: { name: "drill", include: ["drill/*.test.ts"], fileParallelism: false, testTimeout: 240_000 } },
      // The trace and alert tests (plans 06-12, 06-13), against the running stack in the resilience job.
      { test: { name: "resilience", include: ["resilience/*.test.ts"], fileParallelism: false, testTimeout: 300_000 } },
    ],
  },
});
