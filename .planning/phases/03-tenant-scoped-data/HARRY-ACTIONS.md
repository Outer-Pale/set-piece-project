# Phase 3: actions and notes for Harry

Written during the unattended run of 1 to 2 Dec 2026.

## Needs Harry
- Host runs (plan 03-21): `harry-msi-server` with Phase 1's stack and Phase 2's host plans done.
- Tags on `Outer-Pale/chassis`:
  - `git tag v0.1.4 7846be5d097bbf7657396dc394da399c34e421bf && git push origin v0.1.4`
  - `git tag v0.1.5 801c2b78766ccc495d1807cb825c9e170b0ce9d4 && git push origin v0.1.5` (chassis 0.1.5, a TxContext typing fix that template v3 found)
  - `git tag template-v3 59f4b866f6cac38994d3dc46c6655f86ca00b07e && git push origin template-v3`

## For review
- **One-way decisions taken under the unattended rule:**
  - D-05: `tenant_id text` leads every tenant key.
  - D-18: Problem names `precondition-required` (428), `precondition-failed` (412), `idempotency-key-required` (400), `idempotency-in-progress` (409), `idempotency-key-reused` (422). They become permanent when chassis 0.1.4 publishes.
- **Phase 1 and design-record fix:** Postgres 18 refuses to start with `include_dir 'hba.d'` (quoted), the form written in design-checkpoint §4.3 and the E03 spec and plan. The unquoted `include_dir hba.d` works, as proven in CI by plan 03-10. Phase 1's `pg_hba.conf` must use the unquoted form.
- **D-25:** chassis stays on 0.1.x, so 0.2.0 is kept for Phase 7.
