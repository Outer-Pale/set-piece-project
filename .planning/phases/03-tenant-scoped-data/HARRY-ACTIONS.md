# Phase 3: actions and notes for Harry

Written during the unattended run of 1 to 2 Dec 2026.

## Needs Harry
- Host runs (plan 03-21): `harry-msi-server` with Phase 1's stack and Phase 2's host plans done.

## Done
- Tags on `Outer-Pale/chassis` (checked 7 Dec 2026): `v0.1.4` at 7846be5, `v0.1.5` at 801c2b7 and `template-v3` at 59f4b86.

## For review
- **One-way decisions taken under the unattended rule:**
  - D-05: `tenant_id text` leads every tenant key.
  - D-18: Problem names `precondition-required` (428), `precondition-failed` (412), `idempotency-key-required` (400), `idempotency-in-progress` (409), `idempotency-key-reused` (422). They become permanent when chassis 0.1.4 publishes.
- **Phase 1 and design-record fix:** Postgres 18 refuses to start with `include_dir 'hba.d'` (quoted), the form written in design-checkpoint §4.3 and the E03 spec and plan. The unquoted `include_dir hba.d` works, as proven in CI by plan 03-10. Phase 1's `pg_hba.conf` must use the unquoted form.
- **D-25:** chassis stays on 0.1.x, so 0.2.0 is kept for Phase 7.

- **Chassis 0.1.11 (Harry, 7 Dec 2026):** moved from 0.1.5 to 0.1.11 so the contract gate accepts `/.well-known/jwks.json` (fixed in chassis 0.1.9). This phase now carries the later phases' chassis releases too, and `@outer-pale/*` is in `minimumReleaseAgeExclude`, so a chassis release has no 3-day buffer and is trusted on its own CI.
