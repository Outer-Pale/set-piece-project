# Spec review · round 2

Reviewer: fresh-context agent, 26 Nov 2026, given the spec, the sources, the rubric and round 1.

VERDICT: BLOCK

Round 1 findings 1, 2 and 3: resolved.

## Blocking findings

1. **K-1 (a)/(d)** — Kong 3.9 always writes its own `X-Forwarded-For` and `X-Real-IP` after the access phase, so "none of the stripped headers" fails a correct gateway and trips the stop rule. Fix: check the forged values are absent and Kong's own headers hold only the real address.
2. **K-1 (b)** — the "container outside the stack's networks" example arrives from a bridge gateway address after MASQUERADE, so it fails the rule it illustrates; a second outside source may not exist on a single host. Fix: name a single-host method, or make it an open question.

## Non-blocking notes (summary)

2 mislabelled matrix row (I-3, I-4); 3 health checks for every long-running container, incl. Collectors without a shell; 4 the Collector mounts its config; 5 host-metrics Collector on `local` lacks a source, default to `fluentd`; 6 the I-2 stand-in must stay running; 7 logs/traces 7 days untested; 8 add positive reachability checks for K-5b and K-6; 9 check `CapBnd`, not `CapEff`; 10 J-1 before the overlay; 11 name Connect's internal topics; 12 `kafka-init` creates the SCRAM users and depends on `kafka` healthy; 13 the test user's password home; 14 Keycloak objects in A-1, define "clean checkout"; 15 preflight figures have no repo record; 16 test the 2 s timeout; 17 overlay recreates `connect`; 18 secret kinds in `secrets.base.yaml`; 19 open questions real; 20 no master-ADR conflict.
