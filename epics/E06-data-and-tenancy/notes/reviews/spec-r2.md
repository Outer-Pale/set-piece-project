# E06 spec review · round 2

- Reviewer: fresh-context agent, given the spec, the round 1 record, the sources and the stage 2 rubric.
- Verdict: **BLOCK** (2 blocking, 5 minor). All 12 round 1 fixes confirmed present; 11 correct, ID-8 too narrow.

## Blocking
1. (b) ID-8 covers only POST and PATCH; master M0023 "Safe retries" covers every request that creates or changes something, which includes DELETE (C0023 A-4) and PUT. M0023 overrides C0009 R-1. **Fixed.**
2. (a, c) TN-1: `chassis_migrations` and `pgmigrations` are created by node-pg-migrate, so no file marks them; and a `--` comment is not in the catalog, so a database-only check can't see the marker. **Fixed:** the check reads the migration files, and the tracking tables are exempt by name in the committed list.

## Minor
1. (e) OQ-5's proposed answer can't work: `pg/init.sql` is committed and diffed, secrets are never built in CI (R-5), and SCRAM salts are random. **Fixed:** proposal now computes the verifier on the host in `scripts/secrets-init`.
2. (a) CP-2: the generator writes literal content hashes (§4.6, R12-R1); the `${X_HASH:?…}` form is for the hand-written base file. **Fixed.**
3. (c) MG-4 and DB-4 tests incomplete (immutable gate, timeouts, no pooler). **Fixed.**
4. (c) K6-1 has no positive control. **Fixed:** the same run must reach `postgres:5432`.
5. (d) M0021 "Work across tenants … through a chassis helper" not listed. **Fixed:** out of step, after the skeleton (§6 "After the skeleton" item 1, with S3).

All 7 accepted; none rejected.
