# ADR 0001 · A conversation, not a record

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry, after I advised the other option. R-01.1 to R-01.3 are proposed.
- **Level:** Opinion
- **Serves:** S-99
- **Reversal cost:** Low.

## Context

I believe this is right. See ADR 0042 and `evidence/missing.md`. See also ADR 0001, R-02.3, and T-99. And (ADRs 0001, R-03.4 and 0043).

## Decision

Do the thing.

### Rules

| ID | Rule |
|---|---|
| R-01.1 | A rule |
| R-02.3 | A rule from another record |
| R-01.3a | A rule whose id is nearly right |

- A service MUST NOT do the other thing

Every service MUST pin its lockfile, as a plain line with no id.

## Consequences

Say so if you meant something else. See R-03.99 and FF-99.1.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-01.1 | Something is true | A script | Block |
| **FF-01.2** | R-01.1 | A script | Maybe |
| FF-01.3 | R-01.1 |  | Block |
| FF-01.4 | Mentions R-01.1 only in passing | A script | Block |
| FF-01.5 | R-01.1: something that has to be true of the thing | TBD | Block |
| FF-01.6 | R-01.1: something that has to be true of the thing | Someone reads the code at release time | Block |
| FF-01.7 | R-01.1: something that has to be true of the thing | Read by the builder before merging, against the rules in this record | Block |
| FF-01.8 | R-01.1: something that has to be true of the thing | The owner glances at `GrowthBook` | Block |
| FF-01.9 | R-01.1: something that has to be true of the thing | The builder tests it by eye before merging | Block |
| FF-01.10 | R-01.1: something that has to be true of the thing | The owner looks over the test list now and then | Block |

### Rules with no check

- R-01.1
