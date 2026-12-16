# Phase 7: Release, deploy and upgrade (summary)

Phase 7 was planned and tracked in Linear under OUT-200 (now OP-200), with one sub-issue per plan. No plan files were written here at the time (skeleton review 08-03, M33). This file is the record in the repository: what each plan delivered, where, and how it was proven. Linear stays an index.

## Plans

| Plan | Linear | What | Where |
|------|--------|------|-------|
| 07-01 | OUT-346 | Broken fixtures that prove each `conformance()` check | chassis #77 |
| 07-02 | OUT-347 | Known-failing marker for "a service's own credential cannot write" (R-8) | chassis #79 |
| 07-03 | OUT-348 | `release.yml` signs only at a version tag; callers pin it by tag | chassis #80 |
| 07-04 | OUT-349 | Every service image published and signed on `main`, digest recorded as an `image-<name>` artifact | chassis #82; Setpiece #49 |
| 07-05 | OUT-350 | `platform-release.yml`: signed `release.json` with change notes | #36, #78, #81 |
| 07-06 | OUT-351 | Service-level recording rules and the three remaining alerts | #62, #92 |
| 07-07 | OUT-352 | `scripts/deploy`, part 1: verify the release, online and offline | #38, #39 |
| 07-08 | OUT-353 | `scripts/deploy`, part 2: check out the signed commit and bring it up | #50 |
| 07-09 | OUT-354 | `scripts/up` guards: clean signed tree, deployed-host marker, idempotent second run | #51 |
| 07-10 | OUT-355 | Rollback after a migration (rc.3 → rc.4 → rc.3) | #89, #91 |
| 07-11 | OUT-356 | Keycloak rebuild by `pg_restore` keeps every person id | #54, #92 |
| 07-12 | OUT-357 | Self-hosted Renovate that runs `copier update` in the same PR | chassis #87; #80, #85 |
| 07-13 | OUT-358 | Chassis 0.2.0 with one package change and one template change | chassis #89, #90 (then #91, 0.2.1) |
| 07-14 | OUT-359 | Chassis 0.2.0 reaches every service through one Renovate PR | Renovate PR #83 |
| 07-15 | OUT-360 | `scripts/exit-check-step9` and `release-check` on a clean runner | #86 |
| 07-16 | OUT-361 | Host run on `harry-msi-server`: `scripts/up` twice from a clean checkout | host, 15 Dec 2026 |
| 07-17 | OUT-362 | Fresh-host run: deploy, refusals, rollback, hand sign-in | host, 15 and 16 Dec 2026 |
| 07-18 | OUT-363 | Harry's list: rc tags, host runs, G4 | Harry, 10 to 16 Dec 2026 |
| 07-19 | OUT-364 | Ship Phase 7 | plans shipped as PRs on `main`; no single phase PR |

## Evidence

- Releases: `v1.0.0-rc.3` (9946576) is the first good signed release; `v1.0.0-rc.4` (d6b4e7b) followed. rc.1 and rc.2 failed and were fixed by #78 and #81.
- Rollback rc.3 → rc.4 → rc.3 passed in `release-check` run 48790386220 (11 Dec 2026).
- Host run (07-16, 15 Dec 2026): the second `scripts/up --dev` recreated 0 of 27 containers; the stack used about 3.6 GiB of 14 GiB.
- Fresh host (07-17, 15 Dec 2026): `scripts/exit-check-step9 v1.0.0-rc.3 v1.0.0-rc.4` exited 0 in 497 s, with S1, S2 and the Keycloak restore skipped because a real host has no seeded people. On 16 Dec a person signed in through Keycloak's login page via Kong with `setpiece-edge` and PKCE: `GET /v1/examples` answered 200 with the token and 401 without it. That sign-in needed a redirect URI added by hand, which OP-409 now generates.

## Gate G4

Go. The agent recorded it on CI evidence on 11 Dec 2026 and made it final on 16 Dec 2026, once the host runs above were in. See the gate table in ROADMAP.md for who decided each gate.
