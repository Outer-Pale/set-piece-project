# Handoff: Setpiece E01, chassis design checkpoint

Written 25 Nov 2026 to start a new session. Read this first.

## Where things stand

- **The design checkpoint is confirmed.** Version 15 closed after 15 independent review rounds with no critical finding open. On 25 Nov 2026 Harry accepted every recommended ruling, R-0 to R-16 (section 1.3 of the design note).
- **Nothing is built yet.** No ADR has been changed, and the checkpoint work is not committed.
- **The published page** is https://claude.ai/artifact/AyAY1zW75KhMiGXxmBGW5w. It is private, and the local copy is `epics/E01-design-the-service-chassis/notes/design-checkpoint.html`.

## Read in this order

1. `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`:
   - **1.3:** the rulings, all accepted
   - **3.2:** the containers
   - **4.17:** the punch list
   - **6:** the build plan
2. `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`: scenarios S1 to S7.
3. The summary table at the end of `epics/E01-design-the-service-chassis/notes/checkpoint-review-log.md`.
4. `docs/adr/`: the 29 master records. **These win on any conflict.**
5. `docs/chassis/adr/`: the 24 chassis records, all Proposed. 14 of them are flagged for rework, and the design note says which parts still stand.

## Rulings accepted (25 Nov 2026)

| Ruling | Accepted as |
|---|---|
| R-0 | Kong 3.9.x open source, with `pre-function` and `post-function` Lua calling `edge-auth` |
| R-1 | The `chassis` prefix, the nil-UUID reserved tenant, and a schema URL on an owned domain with one immutable file per revision |
| R-2, R-4 | Option B, after the skeleton |
| R-3 | Chassis tables are global and have no RLS |
| R-5 | Service-context tokens use a client-secret file written by `secrets-init` |
| R-6 | `/readyz` fails only on the process, its own database, the migration version and draining |
| R-7 | Request timeout 15 s (18 s at most), drain 20 s, grace period 30 s |
| R-8 | Interim C: services hold the OpenFGA key, and lint forbids writes outside `permissions` |
| R-9 | otel-lgtm |
| R-10 | `ev.*` and `audit.*` are kept without limit until the audit service exists |
| R-11 | A signed `release.json`, and `scripts/deploy` |
| R-12 | The refusal audit is written once per minute |
| R-13 | Idempotency stores 2xx responses only |
| R-14 | `authid` = `sub`; `authclaims` = `client_id`, or `via` through a service hop |
| R-15 | The Keycloak user id is permanent; Keycloak is rebuilt only by `pg_dump` and `pg_restore` |
| R-16 | The store-first, converge permissions write path goes to OUT-5 as its starting design |

## Open fault found after the rulings (not yet fixed)

- **The org name in the signing pins.** Section 4.10 pins cosign identities to `github.com/outer-pale/...`, but the GitHub org is `Outer-Pale`, capitalised. The repository is `Outer-Pale/set-piece-project`. The pin match is exact text, so as written every release would be refused at step 9. There are 8 occurrences of `outer-pale` in the design note. Where the npm scope `@outer-pale/...` is meant, it stays lowercase.
- **The plan assumption in R-1.** R-1 assumes a free GitHub plan. The org is actually on **Team**, so the schema-publishing repositories do not have to be public.

## Concerns raised with Harry (not blocking)

1. **Weight.** The skeleton is about 15 containers on one host with no domain logic yet. Step 1, the host spike, is the cheap point to question it.
2. **Kong.** The open-source line is frozen at 3.9. If K-1 fails in step 1, take R-0 option B (Caddy `forward_auth`) rather than fight the Lua.
3. **Shared disk.** One Postgres server holds WAL for every service's replication slot, so one stalled connector can fill the shared disk. The slot cap and its alert are the guard.
4. **Smaller points:**
   - R-8 relies on lint alone.
   - Keyless signing writes the private repository's name to the public Sigstore log.
   - R-10 lets event topics grow without limit until the audit service exists.

## Next steps

1. **Build step 0.**
   - Write a "Superseded by" block on each of the 14 flagged chassis records.
   - Write a note on M0006 for R-0, because Kong open source has no future line.
   - Fix the casing fault above.
   - `node scripts/adr-check.mjs` must still pass.
2. **Build step 1, the host spike** (design note, section 6).
   - The stop rule: if the host cannot carry the containers, or K-1 fails, stop and bring it to Harry.
3. **Punch list P-1 to P-15.** Apply each item only inside the build step it names. Unreviewed fixes introduced new criticals 7 times during review.

## Working rules for this project

- This is a personal project. Pick the simplest option, and accept rework later.
- Before recording a tool choice, say whether Fastify or the chassis already covers it.
- Master records in `docs/adr/` are locked, and they win over chassis records.
- Commit only when Harry asks. Do not post to Linear unless asked.
- Talk in user terms. Park far-off detail and log ADR conflicts for E01.

## What is in this zip

| Path | Contents |
|---|---|
| `README.md` | The repository readme |
| `docs/adr/` | The master records |
| `docs/chassis/` | The chassis records, requirements and standards |
| `epics/E01-design-the-service-chassis/` | The epic: index, issues, artifacts and notes |
| `scripts/` | The ADR tools: check, trace, build and links |
| `claude-memory/` | Claude's project memory files, to copy into the new session's memory folder if wanted |

## Starter prompt for the new session

> Read HANDOFF.md, then section 1.3, section 4.17 and section 6 of `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`. Start build step 0: fix the `Outer-Pale` casing in the signing pins, write the "Superseded by" blocks on the 14 flagged chassis records, and add a note on M0006 for R-0. Run `node scripts/adr-check.mjs`. Do not commit until I say.
