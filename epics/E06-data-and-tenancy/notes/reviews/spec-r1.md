# E06 spec review · round 1

- Reviewer: fresh-context agent, given only the spec, the sources and the stage 2 rubric.
- Verdict: **BLOCK** (5 blocking, 7 minor).

## Blocking
1. (d) `/readyz` failing on the service's own database is missing; §6 step 3 hands it to step 6 ("`/readyz` checks only the process and draining until step 6"); §4.7; R-6. Fix: add MG-6. **Fixed.**
2. (a) PG-6 contradicts §4.3: `pg-init-services` mounts every service's secrets. **Fixed.**
3. (a) CP-2 narrows P-4 to generated files; Postgres and Kafka are in hand-written `compose.base.yaml`, hashed by `scripts/up` and `scripts/compose` (§4.6). **Fixed.**
4. (b, d) M0023 "every request that creates or changes something accepts an `Idempotency-Key`" not enforced; C0009 9.3 R-1. Fix: registering a POST or PATCH without `idempotent` fails. **Fixed (ID-8).**
5. (c) K6-1 not runnable: migrate is a one-shot, distroless, no `nc`. Fix: exact command, exit code, by IP as well as name. **Fixed.**

## Minor
6. (a, d) C0010 rules that still stand were dropped: 10.5 Kysely types diff, D-1 immutable and additive-only, D-3 never migrate on startup, D-6 same migration, 10.7 `uuidv7()`. **Fixed (MG-4, MG-7, TN-1, DB-5).**
7. (d) Pool maximums under `max_connections` (§4.3) unchecked. **Fixed (DB-4).**
8. (d) `pg-init-services` hardening and network (§4.12, §4.12b). **Fixed (CP-1).**
9. (c) MG-3 test lacks the behind case. **Fixed.**
10. (e) OQ-4 answered by §3.3, §4.3 and S7 (`pnpm platform:generate`). **Fixed: OQ-4 dropped, PG-7 added.**
11. Header: step 6 also depends on step 5 (E05). **Fixed.**
12. (a) TN-1 drops "and are listed" (C0007 Tables row). **Fixed.**

All 12 accepted; none rejected.
