# Phase 2 exit evidence

Gate G2 evidence for Phase 2 ("A person reaches a chassis service through the edge"). Plans 02-24 and 02-25 were re-planned on 8 Dec 2026 to run from code in GitHub Actions instead of on `harry-msi-server` (see the note at the top of each plan). This file is copied from the `edge` workflow's artifact.

- Run: https://github.com/Outer-Pale/set-piece-project/actions/runs/47993911602 (PR #41, head c54f563), `ubuntu-24.04` runner.
- What ran: `scripts/up --dev` (builds `sample` and `edge-auth` from the checkout with `scripts/build-local`, applies the test realm, starts the whole stack), then `scripts/edge-check s1 refusals token-shape expired` and `scripts/service-check`.
- Result: 25 of 25 edge checks and 24 of 24 container checks pass. The `stack` workflow (Phase 1's checks) passed on the same head.

## Index: ROADMAP Phase 2 success criteria

| # | Criterion | Evidence |
|---|-----------|----------|
| 1 | CI installs the chassis with `GITHUB_TOKEN`, runs `sample`'s checks and conformance; stale generated files fail CI | `services` workflow (02-20 SUMMARY); `generate-check` job; this run's image builds use `GITHUB_TOKEN` |
| 2 | `sample` healthy by exec-form check on Node 26 distroless, telemetry reaches the Collector, SIGTERM drains within 20 s | Container checks below: health, health-check shape, non-root and Node 26, no shell, startup span in Tempo, drain (slow request 200, exit within 20 s) |
| 3 | Bad config lists every error; `config describe` with secrets hidden; logs with fixed fields in the store; one report and a 500 Problem without detail | Config errors, config describe, logs in Loki with `trace_id` (also when started with the Collector down), throwing route (also with the Collector stopped). `sample` has no secret settings yet, so the hiding is shown by chassis-core's own tests (`config.test.ts`, `define-service.test.ts`: `db-password = <hidden> (secret file)`), not by this run |
| 4 | A person's Keycloak token through Kong reaches `sample` as a 60 s internal token for `sample` | `edge-check s1` |
| 5 | Forged headers, ID token, wrong `aud`, HS256, unknown or reserved tenant refused; spent budget gives 504 with no onward call | `edge-check refusals` (12 cases, including `forged-headers`: forged `x-chassis-internal-token` and `x-chassis-budget-ms` never reach `sample`; Kong's stripping is also Phase 1's K-1) and `expired`. The spent-budget 504 is proven in chassis-http's `deadline` and conformance tests (02-13) |

Also shown: a second `keycloak-init` run duplicates no organisation, member or user; Kong makes one attempt per request (`retries: 0`) and takes a stopped `sample` out (503), then back in once it is healthy (Q5).

Not shown on a runner: `cosign verify` of the chassis base image (02-03; still on the host list), and `docker stats` on the real host (Phase 1, PLAT-02).

## Edge checks (`scripts/edge-check`)

```
== edge-check s1
PASS s1 (200, one token.issued: aud sample, tenant dev, lifetime 60, sample saw the request)
== edge-check refusals
PASS no-token
PASS malformed-token
PASS id-token
PASS other-client
PASS hs256-token
PASS unknown-tenant
PASS nil-tenant
PASS no-organization
PASS two-organizations
PASS two-tenant-ids
PASS trailing-segment
PASS forged-headers
== edge-check token-shape
PASS typ
PASS alg
PASS aud
PASS client_id
PASS iss
PASS required
PASS organization
PASS no-org
PASS two-org
PASS other-client
PASS id-token
== edge-check expired
PASS expired-token
expired: 66 s elapsed between getting the token and the refusal
```

# Container checks (`scripts/service-check`)

### edge-auth is healthy

```
$ healthy edge-auth
setpiece-edge-auth-1: healthy
```

Result: pass

### edge-auth health check is exec form, 5 s, 3 retries, 60 s start

```
$ healthcheck_shape edge-auth
{"Test":["CMD","/nodejs/bin/node","/app/node_modules/@outer-pale/chassis-core/bin/health.js"],"Interval":5000000000,"Timeout":3000000000,"StartPeriod":60000000000,"Retries":3}
```

Result: pass

### edge-auth runs non-root on Node 26 with one exposed port

```
$ runtime_shape edge-auth
user=65532:65532 exposed={"8080/tcp":{}} node=v26.13.1
```

Result: pass

### edge-auth has no shell

```
$ no_shell edge-auth
OCI runtime exec failed: exec failed: unable to start container process: exec: "sh": executable file not found in $PATH
sh refused, as expected
```

Result: pass

### edge-auth image has no build output or contract sources

```
$ no_build_output edge-auth
no dist/ outside node_modules, no .ts in contract packages
```

Result: pass

### edge-auth image holds no package token

```
$ token_free edge-auth
history matches: 0; image archive matches: 0
```

Result: pass

### sample is healthy

```
$ healthy sample
setpiece-sample-1: healthy
```

Result: pass

### sample health check is exec form, 5 s, 3 retries, 60 s start

```
$ healthcheck_shape sample
{"Test":["CMD","/nodejs/bin/node","/app/node_modules/@outer-pale/chassis-core/bin/health.js"],"Interval":5000000000,"Timeout":3000000000,"StartPeriod":60000000000,"Retries":3}
```

Result: pass

### sample runs non-root on Node 26 with one exposed port

```
$ runtime_shape sample
user=65532:65532 exposed={"8080/tcp":{}} node=v26.13.1
```

Result: pass

### sample has no shell

```
$ no_shell sample
OCI runtime exec failed: exec failed: unable to start container process: exec: "sh": executable file not found in $PATH
sh refused, as expected
```

Result: pass

### sample image has no build output or contract sources

```
$ no_build_output sample
no dist/ outside node_modules, no .ts in contract packages
```

Result: pass

### sample image holds no package token

```
$ token_free sample
history matches: 0; image archive matches: 0
```

Result: pass

### a second scripts/build-local gives the same image ids

```
$ reproducible
before:
sha256:6a2a9df5d858622d5d997037a5e7436e67d2fcaf0dff11a40d38a2afa9635107
sha256:1ffbdc08d8b61525f899ed2817aed0d3422f0d901c1cca1e0007a39211c93fcf
after:
sha256:6a2a9df5d858622d5d997037a5e7436e67d2fcaf0dff11a40d38a2afa9635107
sha256:1ffbdc08d8b61525f899ed2817aed0d3422f0d901c1cca1e0007a39211c93fcf
```

Result: pass

### a bad config stops sample and lists both errors

```
$ config_errors
{"time":"2026-12-08T05:28:19.053Z","level":"error","msg":"/auth/issuer (override from AUTH__ISSUER): must not have fewer than 1 characters","service":"sample","tenant":null,"trace_id":"9e9793203b7d25e87bfa993db9d9e2ed","span_id":"2978aaa837d5b740","correlation_id":null,"event":"chassis.config.invalid"}
{"time":"2026-12-08T05:28:19.054Z","level":"error","msg":"/auth/jwksUrl (override from AUTH__JWKS_URL): must not have fewer than 1 characters","service":"sample","tenant":null,"trace_id":"9e9793203b7d25e87bfa993db9d9e2ed","span_id":"2978aaa837d5b740","correlation_id":null,"event":"chassis.config.invalid"}
exit 1
```

Result: pass

### config describe lists sample's settings and sources

```
$ config_describe
auth.issuer = "http://edge-auth:8080" (override from AUTH__ISSUER)
auth.jwksUrl = "http://edge-auth:8080/.well-known/jwks.json" (override from AUTH__JWKS_URL)
```

Result: pass

### sample's logs reach Loki with trace_id

```
$ logs_in_store
sample lines with a trace_id in Loki: 100
```

Result: pass

### sample's chassis.startup span is in Tempo

```
$ startup_span
chassis.startup traces for sample: 1
```

Result: pass

### sample started with the Collector down still gets its lines to Loki

```
$ logs_after_collector_down
2 start-up lines from the restart reached Loki after 2x5 s
```

Result: pass

### a second keycloak-init duplicates nothing

```
$ keycloak_init_twice
Logging into http://localhost:8080 as user admin of realm master









Logging into http://localhost:8080 as user admin of realm master









keycloak-init exit 0
before (each organization, its members, the user count):
{"alias":"dev","attributes":{"tenant_id":["6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90"]}}
["test-dev","test-two-orgs"]
{"alias":"nil-tenant","attributes":{"tenant_id":["00000000-0000-0000-0000-000000000000"]}}
["test-nil"]
{"alias":"unknown-tenant","attributes":{"tenant_id":["1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9"]}}
["test-two-orgs","test-unknown"]
{"alias":"two-tenant-ids","attributes":{"tenant_id":["2c3d4e5f-6071-4829-93a4-b5c6d7e8f9a0","3d4e5f60-7182-493a-a4b5-c6d7e8f9a0b1"]}}
["test-two-ids"]
"users: 6"
after:
{"alias":"dev","attributes":{"tenant_id":["6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90"]}}
["test-dev","test-two-orgs"]
{"alias":"nil-tenant","attributes":{"tenant_id":["00000000-0000-0000-0000-000000000000"]}}
["test-nil"]
{"alias":"unknown-tenant","attributes":{"tenant_id":["1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9"]}}
["test-two-orgs","test-unknown"]
{"alias":"two-tenant-ids","attributes":{"tenant_id":["2c3d4e5f-6071-4829-93a4-b5c6d7e8f9a0","3d4e5f60-7182-493a-a4b5-c6d7e8f9a0b1"]}}
["test-two-ids"]
"users: 6"
token shape after the re-run:
PASS typ
PASS alg
PASS aud
PASS client_id
PASS iss
PASS required
PASS organization
PASS no-org
PASS two-org
PASS other-client
PASS id-token
```

Result: pass

### Q5: Kong does not retry, and passive health takes a stopped sample out

```
$ kong_retries_and_passive
with sample stopped, 3 requests: 504 503 503; token.issued lines: 3 (one per request: no retries)
further requests until Kong answers 503 (no healthy upstream): 503
sample back: 200 after 5x2 s
```

Result: pass

### the test target of sample starts healthy beside the stack

```
$ start_sample_test
test target healthy after 4x2 s
```

Result: pass

### a throwing route gives one report and a 500 Problem without detail

```
$ throw_once
500 application/problem+json; charset=utf-8
{"type":"https://outer-pale.github.io/set-piece-project/problems/internal-error","title":"Internal Server Error","status":500,"code":"internal-error","retryable":false,"instance":"/v1/fixtures/throw"}
error lines since the call: 1
```

Result: pass

### the same with the Collector stopped

```
$ throw_collector_down
500 application/problem+json; charset=utf-8
{"type":"https://outer-pale.github.io/set-piece-project/problems/internal-error","title":"Internal Server Error","status":500,"code":"internal-error","retryable":false,"instance":"/v1/fixtures/throw"}
error lines since the call: 1
```

Result: pass

### docker stop drains a slow request and exits within 20 s

```
$ drain
slow request: 200 application/json; charset=utf-8
stop took 9.2 s
{"time":"2026-12-08T05:29:35.274Z","level":"info","msg":"drain started","service":"sample","tenant":null,"trace_id":"470a6801d9e071fd0f6b87055745d9ba","span_id":"2377695f6a8e5bef","correlation_id":nul
{"time":"2026-12-08T05:29:44.365Z","level":"info","msg":"drain complete","service":"sample","tenant":null,"trace_id":"470a6801d9e071fd0f6b87055745d9ba","span_id":"2377695f6a8e5bef","correlation_id":nu
```

Result: pass

