# Plan review · round 2

Reviewer: fresh-context agent, 26 Nov 2026.

VERDICT: PASS

Round 1 finding: resolved (step 2 filter; issue 4 removes it).

Blocking findings: none.

## Non-blocking notes (summary)

1. Each issue must append its long-running names to `platform/services.txt`; say what step 3 does with an empty list.
2. Add the `fluentd` logging anchor to the per-container list once issue 7 lands.
3. Issue 11: run the `secrets` section against a temporary directory or before `up-twice`.
4. Issue 11: the positive control can't use the exited `kafka-init`; attach the probe to `data`.
5. Issue 1 CI: a static grep can't know secret values; check for secret-like keys, and exclude probes and one-shots from the restart and health-check greps.
6. Issues 2, 5, 7 and 11 are close to 400 lines; agree a split point (issue 7: Collectors and driver, then otel-lgtm with I-3 and I-4).
7. "Not in this plan" should say issues 1 to 11.
8. Coverage complete; §2a is spread over issues 1, 2, 3 and 8; "Needs" sound; nothing out of step.
