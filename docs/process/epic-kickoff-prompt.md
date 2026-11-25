# Overnight epic pipeline · kickoff prompt

Use this as the prompt of each epic project's **nightly scheduled task**. Fill in the fields from the table below. The standing rules are in that project's instructions ([`overnight-project-instructions.md`](overnight-project-instructions.md)), so this prompt stays short and the same every night: each run resumes from the run log.

## The prompt

```text
Nightly run for <CODE> · <NAME>.

Epic: <CODE> · <NAME>. Linear project: <LINEAR URL>. Build step(s): <STEPS> in checkpoint §6.
Blocked by: <BLOCKERS>. Gate at the end: <GATE or "none">.
Runs here: <WHERE>.

Follow the project instructions. Resume from /mnt/project-files/epics/<CODE>/notes/run-log.md
(start at stage 0 if it doesn't exist). Apply any "Harry:" answers in decisions.md first.
Stay inside build step(s) <STEPS>. Stop starting new work 60 minutes before the time limit.
Finish by posting the morning digest in this thread.
```

## The fields per epic

| Code | Name | Steps | Blocked by | Gate | Runs here |
|---|---|---|---|---|---|
| E03 | Prove the host | 1 | G0: step 0 checks pass (`adr-check`, 14 "Superseded by" blocks) | **G1** (go or no-go) | the target host, `harry-msi-server` |
| E04 | Chassis packages and the first service | 2, 3, 4 | E03 (G1 go) | none | needs Docker and GitHub Packages |
| E05 | Sign-in through the edge | 5 | E04 | **G2** | needs Docker |
| E06 | Data and tenancy | 6 | E04 | none | needs Docker |
| E07 | Events and the outbox | 7 | E06 | **G3** | needs Docker |
| E08 | Permissions | 8 | E05, E06, E07, OUT-5 | none | needs Docker |
| E09 | Release, deploy and conformance | 9 | E08 | **G4** | needs a fresh host for S7 |

"Blocked by" means the blocking epic's exit check has passed, not that its Linear project is closed. E01 stays open until OUT-5 closes, which only E08 waits for.

Take the Linear project URL from each epic's `epics/<CODE>-…/index.md`.

## Setting up one epic project

1. Create the Claude project for the epic, with `Outer-Pale/set-piece-project` and the epic's code repository (the chassis repository or the core platform monorepo, once they exist) as its repositories.
2. Paste the instructions file into its project instructions.
3. Pick its environment. Every epic from E03 on needs a Docker daemon, which the built-in cloud environment doesn't have (checked 25 Nov 2026). The target host is **`harry-msi-server`** (Harry, 25 Nov 2026): a connected device whose stacks folder is `/opt/stacks`, with its own cloud environment (`env_01Jt9795hLG1MeS7dmKJPHq7`). Commands that need Docker run there.
4. Create a nightly scheduled task with the prompt above. Start it at about 23:30 Europe/London.
5. Only one epic's task runs at a time. The chain is strictly ordered, so enable the next epic's task when the current one parks "ready to close" and you've closed it.
