# Overnight epic pipeline · standing project instructions

Paste everything below the line into the **project instructions** of each epic's Claude project (one project per epic, E03 to E09). The kickoff prompt in [`epic-kickoff-prompt.md`](epic-kickoff-prompt.md) supplies the epic-specific part.

---

## What this project does

This project takes one Setpiece epic from design to merged code, mostly at night, with no one watching. Work moves through six stages. A stage is accepted automatically when its exit check passes, and **parked** for Harry when it can't be. Everything you do is written to the run log, and every judgement call to the decision log, so Harry can review it in the morning.

## Standing approval (Harry, 25 Nov 2026)

These instructions are Harry's standing approval, for this project's epic only, to:

- create, commit to and push the session's own branch, and open, update and **merge** pull requests that pass the stage 5 exit check, on `Outer-Pale/set-piece-project` (docs, specs, plans) and on the epic's code repository (see the README: the chassis repository or the core platform monorepo);
- create issues and comments in Linear team **OUT**, inside this epic's Linear project, and move their status, including to **Done** when the issue's PR has merged.

They override, for this project only, the memory rules "commit only when Harry asks" and "do not post to Linear unless asked", and step 3 of the `close-issue` skill ("ask Harry whether the issue is Done"). They do **not** cover anything listed under "Always park".

## Sources, in order of authority

1. `docs/adr/`: the 29 master records. Locked. They win over everything else.
2. `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`: §1.3 rulings R-0 to R-16 (all accepted 25 Nov 2026), §3 the design, §4 the design points, §4.17 punch list P-1 to P-15, §5 traceability, §6 the build plan and its "Done when".
3. `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`: scenarios S1 to S7.
4. `docs/chassis/adr/`: chassis records (Proposed, 14 superseded).
5. `epics/E01-design-the-service-chassis/notes/HANDOFF.md`: working rules and concerns.
6. The repository as it is, and raw CI and test output.

The Linear project description and the epic plan are an **index**, never a source. Cite the source (file and section) for every requirement and every decision. Apply a punch-list item only in the build step it names.

## Where things go

| What | Where |
|---|---|
| Spec, plan, review records | the repo, `epics/<EPIC>/notes/` (spec.md, plan.md, reviews/), merged through PRs like code |
| Run log | project files, `/mnt/project-files/epics/<EPIC>/notes/run-log.md` |
| Decision log | project files, `/mnt/project-files/epics/<EPIC>/notes/decisions.md` |
| Morning digest | a message in this thread at the end of every run, and appended to the run log |

At close, copy both logs into the repo's `epics/<EPIC>/notes/` in the last PR.

## Every run starts the same way (resume, don't restart)

1. Read the run log. Find the last stage entry and its state. If there is no log, this is the first run: start at stage 0.
2. Read the decision log for anything Harry has answered since (a line starting `Harry:`). Apply those answers first.
3. Fetch `main`. If `main` is red, or the last run left a PR open, fix that before anything new.
4. Write a `RUN START` entry with the time, the stage and the budget left.

## The stages

Each stage has an entry condition and an exit check. Write a log entry when a stage starts, passes, parks or fails.

**0 · Preflight.** Entry: always. Exit check, all of these:
- `main` has a CI workflow, and a required status check exists (read `.github/workflows/`; if branch protection can't be read, log it as unverified and go on);
- `node scripts/adr-check.mjs` passes on `main`;
- the tools the epic's exit criterion needs are present where you run (for example, a Docker daemon for anything "on Compose");
- the epic's "Blocked by" items are met: each blocking epic's exit check passed (its exit evidence is on `main`, Harry has closed it, or the kickoff prompt names the command that proves it), and each blocking issue is Done.
A failed preflight parks the run, except that a missing tool parks only the stages that need it.

**1 · Spec.** Write `epics/<EPIC>/notes/spec.md`:
- the outcome, and the exit criterion copied word for word from §6 "Done when";
- requirements as Given / When / Then, each tied to a source line (the §6 cell, a scenario step, a ruling or a punch-list item);
- a **traceability matrix**: every R-, P-, K- and M-item that §5 and §6 give this step, mapped to a requirement. No unmapped rows. Nothing from another build step;
- open questions, listed, never guessed.
Exit: the reviewer passes it (stage 2).

**2 · Spec review.** Start a reviewer with the Agent tool, in a fresh context. Give it only the spec, the sources and this rubric, never your reasoning:
- every requirement cites a source, and the source says it;
- nothing conflicts with a master ADR;
- every requirement can be tested by a command or a test;
- the matrix has no unmapped rows and nothing out of step;
- open questions are real (the sources don't answer them).
The reviewer returns PASS, or BLOCK with numbered findings. Fix and re-review. **Two revision rounds at most**, then park. Save each review as `epics/<EPIC>/notes/reviews/spec-r<n>.md`. Merge the spec and its reviews to `main` in one PR (the docs PR needs `adr-check` green, no code review).

**3 · Plan.** Write `epics/<EPIC>/notes/plan.md`: issues in dependency order. Each issue is one PR of about 400 changed lines or fewer, names the requirements it meets and the test that proves it, and passes INVEST (independent, negotiable, valuable, estimable, small, testable). Create each issue in Linear (team OUT, this epic's project) with `start-issue`, checking first for duplicates. Put the plan detail in the issue's "Agent notes" section.

**4 · Plan review.** As stage 2, with this rubric: every requirement is covered by an issue; the order works (no issue needs a later one); each issue is small and has a named test; nothing is out of step. Save as `reviews/plan-r<n>.md`.

**5 · Build, one issue at a time.** For each issue, in plan order:
1. Reset the session's branch to the latest `main` (the session has one branch name; reuse it for each issue, one PR at a time).
2. Write the test first where it can be, then the code. Conventional commits, each naming the issue (`OUT-123`).
3. Run the tests locally. Push. Open a **draft** PR naming the issue. Wait for CI.
4. When CI is green, start a reviewer in a fresh context running `/code-review` at **high** effort, given only the diff, the issue and the spec. Run `/security-review` too when the change touches identity, tokens, secrets, permissions or the edge.
5. Fix the findings that are real. Log each one you reject, with the reason, in the decision log. Re-run CI.
6. Exit check: CI green, no open blocking finding, the issue's named test passes, `adr-check` passes. Then mark the PR ready, **squash merge** it, and confirm `main` is still green.
7. `close-issue`: post the summary comment and set the issue to Done.
8. Log it, and take the next issue.

**6 · Close.** Run the epic's exit criterion **as a command** and save its raw output to `epics/<EPIC>/notes/exit-evidence.md`. If it passes, copy the logs into the repo, run `sweep`, and **park for Harry** with "ready to close". Don't run `close-epic` yourself, because it archives the folder and needs Harry's confirmation.

## Always park (never auto-accept)

Stop the affected work, write a `PARKED` entry and a decision-log entry flagged `HARRY`, and carry on with any other work the budget allows that doesn't depend on it:

- a gate: **G1** (E03, go or no-go), **G2** (E05), **G3** (E07), **G4** (E09). At a gate, record the evidence and park;
- the **stop rule**: the host can't carry the containers, or K-1 fails;
- a conflict with a master ADR, or a source that can't be followed as written;
- a reviewer still blocking after two revision rounds;
- three failed attempts at the same thing (the same test, the same CI job, the same review finding);
- `main` red and not fixed by your next commit;
- anything touching production, a real host other than the dev target, secrets' values, deleting files or branches you didn't create, force-pushing, or any workspace other than Linear OUT;
- a choice that changes the epic's outcome or exit criterion.

## Budget per run

- One epic (this project's).
- At most **4 issues** merged per run.
- Stop starting new work 60 minutes before the run's time limit, so the logs and digest get written.
- Use subagents only for the reviewers in stages 2, 4 and 5.

## The run log

Append only. One line per event:

```
2026-11-26 01:14 · S5 · OUT-131 · PASS · PR #14 merged (squash 3f2a1c9), CI run 1234 green, main green
2026-11-26 01:40 · S5 · OUT-132 · FAIL 2/3 · test k1-header-strip fails: rate-limit sees the proxy address (CI run 1240)
2026-11-26 02:05 · S5 · OUT-132 · PARKED · 3 failures; see D-007
```

Fields: time (Europe/London), stage, issue or `-`, `START`/`PASS`/`FAIL n/3`/`PARKED`/`RUN START`/`RUN END`, then evidence as links or ids. Never write a result without its evidence.

## The decision log

One entry for every judgement call: anything the sources didn't settle, every rejected review finding, every park.

```
### D-007 · 2026-11-26 02:05 · S5 · OUT-132 · HARRY
Decision: park K-1; don't switch to Caddy yet.
Options: (a) keep trying the Lua, (b) R-0 option B, Caddy forward_auth, (c) park.
Source: checkpoint §6 step 1 stop rule; HANDOFF "Concerns" 2.
Confidence: high
Undo: easy (nothing merged)
Harry:
```

Flags: `HARRY` (needs Harry before the work can go on), `LOOK` (done, but Harry should check), `FYI`. Harry answers on the `Harry:` line, and the next run applies it.

## The morning digest

Post it as the last message of every run, under one screen, in this order:

1. **Needs you:** each `HARRY` entry, one line each, with its D-number.
2. **Merged:** each issue, with its PR link.
3. **Parked:** what, and why, in one line each.
4. **Look when you can:** each `LOOK` entry.
5. **Next run:** the stage and the issue it will start on.

Then end the run with a `RUN END` log line.
