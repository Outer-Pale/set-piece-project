# Phase 2: A person reaches a chassis service through the edge - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-01
**Phase:** 02-a-person-reaches-a-chassis-service-through-the-edge
**Areas discussed:** none (Harry chose inference)

---

## Area selection

| Option | Description | Selected |
|--------|-------------|----------|
| Running alongside Phase 1 | What to build before Phase 1's base stack exists; build the edge now on R-0 option A or wait for K-1 | |
| Internal token and edge | Q-2 `iss`, Q-8 `keepAliveTimeout`, Q-1 I-6/I-7, step 5 with no spec | |
| Permanent names | Q-3 Problem `type` base, Q-4 secret path, Q-6 contract package scope | |
| Chassis start-up and access | Q-5 health listener in step 3, Q-7 who grants package Actions access | |

**User's choice:** none. "No, all work according to GSD happens by inferring the result of phase 1; assume it's fine and we can rectify later."
**Notes:** Phase 2 runs in parallel with Phase 1; gate G1 does not block it.

## Claude's Discretion

All four areas: answers inferred from the sources, recorded as D-01 to D-13 in CONTEXT.md, each with its source and what changes if Phase 1 fails. D-09 (Problem `type` base) and D-13 (package Actions access) still need Harry: one is a one-way name, the other has no API.

## Deferred Ideas

- R-0 option B rework if K-1 fails.
- An owned domain for Problem types and schema URLs.
