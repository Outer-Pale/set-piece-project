# Spec review · round 1

Reviewer: fresh-context agent, 26 Nov 2026, given only the spec, the sources and the stage 2 rubric.

VERDICT: BLOCK

## Blocking findings

1. **K-6** — Postgres and Kafka are on `services` and `data`, and Connect is on `data`, so 8083 is reachable from them by design (§4.12 table; §3.2 note). Fix: limit K-6 to containers on `services` or `ops` that are not on `data`, with a note that this is the intent of §4.12's "no service can reach it".
2. **B-5 / D-4** — M0013 ("never passed in environment variables") applies to every container, but B-5 covers only Keycloak, OpenFGA and Kong's key; D-4 is silent on where the worker's SASL passwords come from. Fix: no container holds a secret value in `Config.Env` or `Config.Cmd`; the worker's SASL passwords come from `/run/secrets`.
3. **K-1 (b)** — the test doesn't say where clients send from. Through Docker's userland proxy or from containers on `edge`, the check can pass while real outside clients share one bucket (§4.6 "Kong sees real client addresses"). Fix: send through the published 443 from at least two non-bridge source addresses and record the address Kong sees.

## Non-blocking notes

1. Exit criterion matches §6 step 1 character for character.
2. Open question 3 is answered by P-6; make it a reading note.
3. Test fixtures (spike database, roles, secrets, pg_hba line, Connect secret, echo upstream, stand-in targets, Kong test routes) have no stated home.
4. D-3 / P-1: say why the `edge-auth` half is step 5.
5. A-5: the Compose version has no repo source.
6. Open question 2: D-002 isn't in the repo.
7. K-3 (c): the DDL has no `ce_source` column to "replace".
8. K-3: `cmd\.()` in `isMine` with no declared targets.
9. C-3's test doesn't isolate pg_hba from the CONNECT revoke.
10. I-1: `local` driver for the host-metrics Collector is the spec's own choice.
11. I-3: 35-day retention isn't tested.
12. K-6d / F-2: a `build:` stub would fail the digest check.
13. K-1 (a): name the forwarded-identity headers.
14. Traceability complete; nothing out of step found.
