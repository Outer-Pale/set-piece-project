# Overnight pipeline · dry run against E03

25 Nov 2026, 23:40 Europe/London. This walks the rules in [`overnight-project-instructions.md`](overnight-project-instructions.md) against E03 as the repository and Linear stand tonight. **Nothing was built, and no Linear issue was created.**

## Verdict

**A real run tonight would park at stage 0**, for two reasons, both outside an agent's reach:

1. **No CI.** `main` has no `.github/workflows/`, so there is no required check, and stage 5 has nothing to merge on. Branch protection couldn't be read from this session (no tool for it), so it is unverified.
2. **No Docker daemon where the run executes.** The built-in cloud environment has the Docker client (29.9.3) but no daemon (`/var/run/docker.sock` is missing). Step 1's exit criterion runs "on the target host, from a clean checkout, with `scripts/up`", so it needs that host anyway.

With both fixed, the run would get as far as the end of stage 6 and then **park at G1**, which is the intended stop: G1 is a go or no-go for Harry.

## Stage by stage

| Stage | What would happen | Result |
|---|---|---|
| 0 · Preflight | CI: **missing**. `adr-check`: passes (24 records, run tonight). Docker daemon: **missing**. Blocker G0: met (`adr-check` passes, 14 chassis records carry "Superseded by", no lowercase `github.com/outer-pale` pins left in the checkpoint). Linear E03 (P-OUT-15) has no issues yet, so there are no duplicates | **PARKED** (CI). Docker parks stages 5 and 6 only |
| 1 · Spec | Would write `epics/E03-prove-the-host/notes/spec.md` from §6 step 1. Its exit criterion is the §6 cell word for word: every container healthy after `scripts/up` twice, with `docker stats` memory, then K-1 to K-6. The matrix rows come from §6 step 1 and the epic plan's traceability for E03: R-0 (K-1, K-2), R-1 prefix, R-9, P-1 (the Kafka half), P-6, P-7 (`platform/services.txt`), and the records M0003, M0006, M0007, M0010, M0014, M0016. Expect about 25 to 35 Given/When/Then requirements, because K-3 and K-6 hold several checks each | would run (docs only) |
| 2 · Spec review | Fresh reviewer, rubric as written. The likely finding: K-6's "no Collector can reach a Docker socket" and P-6's network correction must both cite §4.12 and agree with it | would run |
| 3 · Plan | Probably 6 to 8 issues: the Compose base and networks; `secrets-init` and `up`; `pg-init`, `openfga-migrate` and the hand-written realm; Kafka format and `kafka-init` ACLs; the stub `edge-auth` and Kong (K-1, K-2); the outbox and connector check (K-3); the token and client checks (K-4, K-5); and the network and secret checks (K-6) | would run |
| 4 · Plan review | As stage 2 | would run |
| 5 · Build | Needs CI to merge and Docker to test. At the budget of 4 issues a night, this is about two nights | **PARKED** (no CI, no Docker) |
| 6 · Close | Run `scripts/up` twice, then K-1 to K-6 as commands, and save the raw output to `exit-evidence.md`. The **stop rule** applies at any point: if the host can't carry the containers, or K-1 fails, park and flag `HARRY` | **PARKED at G1**, by design |

## What the morning digest would have said

> **Needs you:** D-001 · add a CI workflow to `main`, and make it a required check. D-002 · choose where E03 runs: a host with a Docker daemon.
> **Merged:** nothing.
> **Parked:** the whole run, at stage 0 (no CI).
> **Next run:** stage 0 again, then stage 1.

## To unblock a real first night

1. **CI.** Done in this PR: `.github/workflows/ci.yml` runs `adr-check` on every PR and on pushes to `main`. Still needed: make it a required check. The original step was: add a minimal workflow that runs `node scripts/adr-check.mjs` on every PR, and later each epic's tests. Then make it a required check on `main` in the repository settings. Only Harry can change the settings. The workflow itself can be its own small PR.
2. **Where E03 runs.** One of:
   - **a cloud environment with Docker.** This only works if a cloud environment can run a Docker daemon. If it can't, the cloud can't be the "target host";
   - **the target host itself**, through a Remote Control session or a self-hosted GitHub Actions runner. The host has to stay on overnight, and a Remote Control approval can't be given while Harry is asleep, so a runner is the better fit there.
   **Settled 25 Nov 2026:** Harry named `harry-msi-server` (stacks folder `/opt/stacks`) as the target host. How a nightly run reaches it unattended still has to be proven on the first night.
3. **E01 in Linear.** P-OUT-1 still shows Backlog, although step 0's work is on `main`. That doesn't block E03 under these rules, because G0 is checked by command.
