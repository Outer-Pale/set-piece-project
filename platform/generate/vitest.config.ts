import { defineConfig } from 'vitest/config';

// pg-init.test.ts starts Postgres 18 in a container: first pull and start are slow.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 240_000 } });
