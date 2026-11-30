# Synthesis summary

Mode: new (re-run, 30 Nov 2026). Precedence: ADR > SPEC > PRD > DOC (per-doc precedence 0 for ADRs, 1 PRD, 2 DOC).

Scope: the platform build in Outer-Pale/set-piece-project (services and contract packages, ADR 0002 updated 30 Nov 2026). The service chassis and service template live in Outer-Pale/chassis and are an external dependency. docs/chassis/ was deliberately not ingested; chassis ADR numbers cited inside the master ADRs are context only.

Changes since the last run: (1) the process-doc cross-ref cycle is broken, so both process docs are now synthesized into context.md; (2) ADR 0020 is a resolved decision (Harry, 30 Nov 2026: circuit breaker on by default for every target), recorded as INFO.

## Doc counts by type
- ADR: 29 (all locked)
- SPEC: 0
- PRD: 1 (docs/designs/setpiece-product-definition.md, medium confidence, provisional, no formal acceptance criteria)
- DOC: 3 (docs/process/overnight-project-instructions.md, epic-kickoff-prompt.md, dry-run-E03.md; all synthesized)
- UNKNOWN: 0
- Not classified: docs/adr/README.md (its "Not yet decided" list repeats open items already recorded in the ADRs)

## Decisions locked: 29
ADR-0001 to ADR-0029, all in decisions.md, sources docs/adr/NNNN-*.md. ADR-0020 carries Harry's 30 Nov 2026 confirmation (on by default); its starting thresholds are still to be set.

## Requirements: 16
REQ-product-definition, REQ-glossary, REQ-example-journey, REQ-deployed-customer, REQ-shell, REQ-applications, REQ-library-app, REQ-floors, REQ-artifacts, REQ-projects, REQ-personal-floor, REQ-day-one-patterns, REQ-people-model, REQ-standard-object-model, REQ-agent-entry-point, REQ-intent (deferred). Only REQ-product-definition and REQ-example-journey have any acceptance text in the source; the rest are marked absent. Scoped to the platform build; chassis work is an external dependency.

## Constraints: 0
No SPEC documents. Technical constraints are in the ADR decisions.

## Context topics: 5
Overnight pipeline standing instructions; kickoff prompt and per-epic fields (E03 to E09); E03 dry run; open product questions (PRD); items handed to the chassis epic (external dependency).

## Conflicts: 0 blockers, 0 competing variants, 0 warnings, 8 info (ADR 0020 auto-resolved, cycle resolved, ADR over PRD on front end, plus five non-conflict notes)
Detail: /home/user/set-piece-project/.planning/INGEST-CONFLICTS.md

## Files
- /home/user/set-piece-project/.planning/intel/decisions.md
- /home/user/set-piece-project/.planning/intel/requirements.md
- /home/user/set-piece-project/.planning/intel/constraints.md
- /home/user/set-piece-project/.planning/intel/context.md
- /home/user/set-piece-project/.planning/INGEST-CONFLICTS.md
