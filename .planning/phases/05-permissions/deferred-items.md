# Phase 5 deferred items

- **05-27: `testcontainers` resolution in the first `services` run.** chassis-testing's `startTestKafka` (and `startTestPostgres`, via `@testcontainers/postgresql`) import testcontainers dynamically; chassis-testing declares `@testcontainers/postgresql` only as an optional peer and no Setpiece service declares either. When the D-13 install first runs, check that both resolve from chassis-testing (hoisted, or declared by chassis-testing). Not fixed here: adding packages is not auto-fixable.
