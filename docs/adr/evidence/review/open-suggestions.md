# Review suggestions not yet applied

Rounds 18 to 21 of the five-reviewer review of this folder. This is a working note, not a record.

Rounds 20 and 21 reviewed the same text and neither found a direction-level issue, which is where the review loop stopped. Rounds 18 and 19 also reviewed one text: round 18 found none, and round 19 found one, an option for the audit trail that had not been weighed. It is now set out in ADR 0017's options table (T-81).

**The owner's rulings of 20 Nov 2026 came after this list was made, and they make some of it moot.** Anything below about the one-time password, account creation and removal, the token exchange and its proof, the timed re-read of the key folder, an undo that loses nothing, withdrawn releases, or an audit store that reads every event no longer applies. The rest stands.

Everything below is a detail suggestion. None is applied unless the next paragraph says so. Applying detail fixes after a clean round twice produced the next round's direction-level findings, so they are listed here to pick from. Several appear in more than one round, which is a fair sign they matter.

Applied before round 20, from the round 18 and 19 lists: 1, 2, 23, 24, 26, 29 and 34 of round 18, and 9 in part (the rule, not its check); D1, 1, 3, 4, 12, 18, 27, 29, 31 and 40 of round 19, and 2 and 17 in part.

The counterexample models named below are in `evidence/models/open/`. They are not part of the self-test.

## Round 18 detail suggestions (not applied)

Round 18 found no direction-level issues. These are the detail suggestions the five reviewers made. None is applied: the records were left unchanged so that round 19 reviews the same text.

### Scope and fitness for purpose

1. 0022, 0026, README, readiness: the chassis's grant operation and list helper call fixed relation names on any home (add, manage, view, the narrowing mark). Add a rule to 0022 that every core type that can be a home defines those names, and correct README ("not needed to design the chassis") and readiness ("asks little of the chassis").
2. readiness, 0026, 0022: the first services' blocking tests need a project type with an owner, and a type cannot move later. Require the project type's first owner (Organisation or a Projects service) to be chosen before Files is scoped.
3. 0017, 0025, 0026, 0014: FF-17.4 demands one event for every committed change, but a pending upload (R-26.5) and a pending person (R-14.6) commit with no event by design. Say in R-25.6 and FF-17.4 that a pending row publishes nothing, and test that.
4. 0009, 0010, 0025: FF-25.4 and FF-10.2 make the chassis build command and reply handling before any saga exists, against R-09.12. Scope those clauses to "once a service declares a saga".
5. 0022, 0028, scenarios: moving a permission type to a new owner is "designed when first needed", yet R-22.11, R-28.12, FF-28.10 and S-21 carry part of a design. Delete the type-move clauses and keep 0028's open question.
6. 0022: FF-22.4 runs platform-wide outcomes in every service that checks permissions, `edge-auth` included. Keep outsider-refusal and revoke per service; move publishing and S-22 clauses to FF-26.4, the role owner's test and FF-22.6.

### Security

7. 0015, 0006, 0027, 0028: `edge-auth`'s sign-in routes take public POSTs and cookies, but no declared caller kind covers them. Add "`edge-auth` sign-in" as a caller kind in R-15.2 that R-15.6 refuses elsewhere; check in FF-15.3 and FF-27.4.
8. 0006, 0014: R-06.10 leaves all of `edge-auth` out of header replacement, including the one-time-password reply. Exempt only Set-Cookie on sign-in routes; put no-store, nosniff and the gateway's policy on every `edge-auth` response; add to FF-06.7 and FF-14.1.
9. 0024: R-24.8 does not rule out unsafe-inline or unsafe-eval, or set object-src, base-uri or form-action, and FF-24.5 only checks a policy is present. List the directives and parse the header in the check.
10. 0014, 0006: Kong passes Keycloak's routes through whole, so a client's Forwarded header reaches Keycloak as trusted; the spike runs `--hostname-strict=false`. Fix proxy-headers in R-14.3; have Kong drop Forwarded and set X-Forwarded-* itself; FF-14.2 sends a forged forwarded host.
11. 0029, 0016: R-29.2's admin interfaces leave out the Collector's extensions (zpages, pprof, health) and OpenFGA's playground and metrics port. State that the Collector exposes only its OTLP intake on platform and OpenFGA only key-guarded ports; add to FF-29.2.
12. 0029: R-29.12's re-check when a result is handed over has no fitness function. Add a case: a person revoked between starting work and polling its 202 resource gets nothing.
13. 0027 evidence: the spike's `edge-auth` stand-in treats a missing method as GET, the opposite of FF-27.3. Default it to changing; add missing-method and unknown-method cases to run-tests.sh section 6.
14. 0004: FF-04.1 claims R-04.6 but tests only the replication role against Keycloak's and OpenFGA's databases. Add a refusal for a service's runtime role.

### Consistency and testability

15. 0017, 0010, T-36: the audit store's repeat key is source, subject, type and version, but nothing says where the schema version lives; the spike puts it in the type, so a change in two schema versions would be recorded twice. State in R-25.2 that the schema version travels in `dataschema`, never in `type`.
16. compose-policy.mjs: gateway exemptions are granted by name; a second container named `kong` with another image can publish a port. Recognise the gateway by image only and fail when more than one container publishes off loopback.
17. compose-policy.mjs: `security_opt: ["seccomp=./allow-all.json"]` passes. Refuse any seccomp= or apparmor= value not listed in policy.json.
18. compose-policy.mjs: credentials outside Compose secrets are never compared (a bind to /run/secrets/, or a file-backed config holding a password given to two services). Refuse binds and configs targeting /run/secrets/; hash bind and config sources into the shared-secret map.
19. compose-policy.mjs: `Basic <base64>` in an environment value passes. Add a Basic pattern to SECRET_VALUE.
20. master-adr-check.mjs: the "still proposed" guard is beaten by a status line that says "awaits the owner's ruling" without "proposed", and by a settled-by cell that names an accepted rule beside a proposed record number. Count any proposed record number in the cell; fail a status sentence that mentions a ruling without "proposed".
21. FF-06.7, 0006: the spike's Kong script has only an access phase, so R-06.10's header part (script-typed responses as plain bytes) is unbuilt and unstated. Name the four headers the spike checks; add "header phase not built" to 0006 Consequences.
22. R-29.11: omits the Collector, which takes every service's telemetry and reads Docker's log folder (every container's environment). Add it to what a breach exposes.
23. R-28.6 vs R-28.18: R-28.6's order never places the first-apply seed job. Add it before the gateway.
24. R-29.12 vs R-29.4: "authorised by the called service's declaration alone", yet R-29.4 also refuses a presenter whose key file omits the route. Say "by both services' declarations, never by OpenFGA".
25. R-01.1 vs R-15.2: R-01.1 makes declarations name the terms a service owns; R-15.2 omits terms and FF-01.3 checks only domain and force. Add terms to both.
26. FF-03.1: says "no added capability"; R-03.5 and R-29.3 allow listed ones. Say "no capability beyond those listed".
27. FF-22.5, README: name late_fga_write.py and perm_crash_inflight.py in FF-22.5's How; README's model list omits the latter.
28. R-10.12 vs recovery-spike/supervisor.sh: the spike drops any lost inactive slot without checking it names a generated connector. Add that to results.md's notes.

### Operator

29. 0028 R-28.6, R-28.18: add the seed step to R-28.6 after the services and before the front end's server, waiting until the first administrator's grant reads back from OpenFGA.
30. 0028 R-28.15, 0029 R-29.10: the leaked-credential path covers key pairs only. Add: a leaked OpenFGA key is withdrawn first, checks fail closed (S-4) until each service restarts with the new key; add to FF-28.9.
31. 0028 R-28.12, 0003 R-03.9: one-way upgrades leave out GrowthBook and the telemetry stores. List them, or define the list as every image that owns a named volume or keeps data in another product.
32. FF-03.3, FF-10.5, FF-10.7, FF-18.3: each says "Block the release" but runs nightly or on the host after the release exists; spike-nightly.yml is tied to no release job. Have the release job require them green on the release commit; host-side checks say "fails the apply, which stays recorded as begun".
33. 0028 R-28.11, R-28.17: apply never skips a release, but nothing says when a release is cut. Say releases are cut deliberately (a tag) and batch merges; apply may step through a chain to a named release in one run, stopping at the first failure.
34. 0004 R-04.5: "one for each short-lived job that can run beside a service" could reserve up to thirty connections. Say "one for the single short-lived container R-03.2 allows at a time".

### Architect

35. 0014 R-14.6: an `edge-auth` that crashes with an enable still at Keycloak restarts without its lock. Add "an `edge-auth` that has just started makes no call to Keycloak until Keycloak's request time limit has passed"; add the variant to FF-14.1. Model: evidence/models/open/kc_crash_inflight.py.
36. 0022 R-22.10, 0014 R-14.6, T-13: a revoke's note is put right only at start-up; a failed revoke followed by a failed grant-again with no crash leaves the owner saying granted while OpenFGA refuses. Re-process open notes and pending requests on a timer as well; add a put-right failure without a crash to grants_model.py. Model: evidence/models/open/revoke_note_liveness.py.
37. 0007 R-07.5, 0003 R-03.12, S-7: a message whose failure looks like an outage is never parked, and the operator can act only on parked work. Add an operator command that parks the message at the head of a stopped consumer as the message's own fault.
38. 0028 R-28.6, R-28.18, 0029 R-29.4: the seed's grants need the service's key, which R-29.4 does not give a job. State what a job holds; have apply wait until the permissions service has applied the seed's writes.
39. 0007 R-07.7: a consumer of history starts from the earliest record on its first run, so a Notifications service would act on up to fourteen days of old events. Have each consumer of history declare where it starts (R-15.2): the earliest record, or the end with the gap recorded.
40. 0014 R-14.6, 0023 R-23.4, S-20: if the reply handing over a one-time password is lost, both a repeat and a new request are refused. Let the route replace a one-time password that `edge-auth` itself issued while the account has never signed in, and audit it.
41. 0026 R-26.7, 0022 R-22.8, R-22.17: an upload can answer "still being made visible", and the library's attach then fails the can-see check. Say the application attaches only once the file is visible, and retries when refused.

### Costs the reviewers would still challenge (already accepted or set out as options)

- OUT-5: the shape with no permissions service (scope).
- T-79: undo by restore behind a shut gateway (scope).
- T-73: leave the token exchange out until a route needs it (scope).
- R-29.10 / T-12 / T-34: a proxy that splits OpenFGA's check paths from its write paths (security, architect).
- T-19: GrowthBook and MongoDB take about 1 GiB and serve no scenario (operator, architect).
- T-33: `edge-auth` carries four jobs and is the one service whose breach nothing limits (architect).
- T-2, T-68: a hung container is only an alert while alert delivery is open; the first security fix to Keycloak or OpenFGA may be one-way and waits on a backup design (operator).

## Round 19 suggestions (same text as round 18; not applied)

Round 19 reviewed exactly the text of round 18. Four of five reviewers found no direction-level issues. The scope reviewer raised one.

### Direction (scope reviewer)

D1. 0017, 0011, 0015, 0025: the audit trail is built by one consumer of every event type on every topic. That goes past what S-15 measures, hands the audit store every service's full state, and is the only reason no event topic may be compacted. Option to set out: the chassis writes an audit record (envelope only, no state) in the change's own transaction for each type a service declares accountable, starting with access changes and R-17.9's audited reads; the audit store reads only audit-record topics; drop the every-type consumer kind from R-15.2 and R-25.4, and the audit reason from R-11.4.

### Scope detail

1. 0022, README, readiness: R-22.17's grant operation checks "may add to", "manages" and "can see" against the core module, so the chassis needs fixed relation names now. Give R-22.17 the device R-22.14 uses (the core module marks the relations under fixed names) and correct README:111, readiness:32 and :48, and changes-from-master-records.md:49.
2. 0028, 0029: put the first-apply seed job in R-28.6 after the services and before the gateway; state in R-29.4 that a row-change job gets the runtime role's password and the service's private key, and nothing else.
3. 0026: R-26.6 "is seen by that project's members until it is published" reads as members losing sight on publish. Say "is seen only by that project's members until it is published".
4. 0029, 0013, 0028: the timed re-read of the key folder, call lists and model id (with a 503 after two missed reads) is more than C-4 needs. Add to 0029's options: read at start-up and restart every checker when a key is withdrawn.
5. 0029: the record holds four decisions that can be ruled separately (networks and credentials, Kafka sign-in, the token exchange, R-29.12's exception to R-22.1). Split, or list 0029 beside 0028 in readiness.md.

### Architect detail

6. 0022 R-22.11, 0014 R-14.6, OUT-5: waiting out OpenFGA's request time limit does not bound when a write lands (a deadline does not undo a COMMIT Postgres already received). After an unknown outcome, re-send the same write until OpenFGA answers; for a crash, a reconciler that tails OpenFGA's ReadChanges. Models: evidence/models/open/late_past_limit.py, crash_past_limit.py. Review Keycloak's limit in R-14.6 the same way.
7. 0014 R-14.6: pending account work is finished only at start-up; after a reboot `edge-auth` may not be up yet. Finish at start-up and then on a timer until none is left, and alert on an old note.
8. 0025 R-25.5, 0007 R-07.7: a consumer that moves to a new schema version's topic after reading the old one to its end has no stated starting point on the new topic. Read the new topic from its earliest record, or drop that alternative for R-07.7's rebuild. Model: evidence/models/open/topic_switch.py.
9. 0007 R-07.5: an attempt with no recorded ending counts as the message's own failure, so a power cut or a deploy's stop timeout counts against a healthy message. Record the host's boot id and any stop signal with each attempt.
10. 0026 R-26.12: the free-space floor is checked when an upload starts, so several streamed uploads can pass together. Reserve each upload's declared length; abort a stream that crosses the floor.
11. 0028 R-28.11, FF-28.6: migrations in one transaction rule out CREATE INDEX CONCURRENTLY, which squawk's default rules require. Name the rule set with the concurrent-index rules off.

### Security detail

12. 0026, 0022: whoever manages a project can still move or publish its work to their own personal floor, so S-3 fails for them once removed. In the first release, project-homed work is neither moved out of its project nor published to a personal floor; add to FF-26.4 and FF-22.4.
13. 0015, 0022: FF-15.3 omits R-15.6's last clauses, and R-22.5 relates every thing to its tenant, so a module defining `viewer: member from tenant` passes. Check every path to a viewing relation passes through a core floor, project or role relation or the share relation.
14. 0011, 0022: R-11.6 and R-22.14 check returned rows, not the filters or sort keys applied; filtering by a hidden owner's field is an oracle on S-2. A filter or sort on another owner's field applies only where the caller passes the check.
15. 0012: no fitness function sends R-12.3's refusals to every route of a running service. FF-12.1 drives every route of the running router and fails on a route missing from the API document.
16. 0029, 0014: R-29.11 says a breached people service can create and disable accounts, but it can also enable one. Refuse an enable presented as the service for an account that has ever signed in, or state the exposure.
17. 0024: R-24.8 and FF-24.5 name the exact directives (`script-src 'self'` without unsafe-inline, unsafe-eval, data: or blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none').
18. 0029, 0021: R-29.13 accepts the platform tenant on any token, a person's included. Take it only on a service's own token; add to FF-29.6.

### Operator detail

19. 0028: "leaves that one service out" is undefined on a later release; under R-28.8 it could stop a working service. After the first release a service whose migration or slot fails keeps its previous image, entry, key file, connector, slot and routes.
20. 0028: nothing stops a release dropping a column while an earlier release's row-change job still has rows to move. Apply refuses a release that marks a removal while that job still reports work.
21. 0028: put the seed between the services and the gateway; on a first apply keep the gateway shut until edge-auth, the services that own people and floors, and the seed have succeeded.
22. 0028: a first apply against volumes that already hold data would mint a second tenant and store. A first apply refuses unless the data volumes are empty.
23. 0004: no rule sizes max_wal_senders or max_replication_slots (default 10 equals ten connectors). Require connectors plus headroom; count connectors' connections during a re-read.
24. results.md, 0010: the supervisor's 64 MiB is the limit given to a bash loop without timeouts or metrics. Mark the figure as assumed.
25. 0028, spike-nightly.yml: FF-28.2 says a standard GitHub runner; the workflow says it needs a larger one. Decide and name the runner size.
26. 0003: FF-03.7 on the live host would put about 180,000 synthetic events into real outboxes and the audit trail. Run it as a throwaway Compose project on empty volumes with the live platform stopped.

### Consistency and testability detail

27. 0028 R-28.6/R-28.18: apply's order has no place for the first apply's seed job. Put it after services.
28. 0010 R-10.4, FF-10.5: a lost slot is re-read in sequence order, not commit order, and the test cannot tell the two apart. Add "the outbox row is written after the thing's row is locked".
29. readiness item 4, T-80: floors have a first owner and projects none. Name the first owner of projects.
30. 0006 R-06.6: the correlation id reaches a service only inside the internal token, so public routes fail S-13. Kong also sends it as a header of its own.
31. 0012 R-12.9, 0013 R-13.9, 0028 R-28.4: keys re-read "when it changes" against R-29.4's "at a stated interval"; T-59 is closed with the old wording. Cite R-29.4.
32. 0015 R-15.4: "fails CI before that" misses a declared call its callee does not admit. Add it to R-15.6's conflicts.
33. master-adr-check.mjs: the proposed state is followed one level only (a rule that cites a proposed rule passes as ruled); record numbers beside rules are ignored. Follow citations; read record numbers even beside rules.
34. master-adr-check.mjs: a Block row whose How says "a test will be written once the first service exists" passes. Refuse future wording on any row that is not Review.
35. master-adr-check.mjs: any id before a colon counts as coverage. Count only the ids at the start of the cell.
36. compose-policy.mjs: a network with `driver: macvlan`, or an unlisted external network, passes. Refuse any driver but bridge and any unlisted external network.
37. compose-policy.mjs: SECRET_VALUE matches only `password=`; `"database.password":"hunter2"` and `password: hunter2` pass. Match the colon form too.
38. capacity results.md row 10, FF-25.6: "whole envelope" is unproven; `ce_specversion` prints as 1 and the test greps only its name. Force a string, assert the value, reword FF-25.6.
39. 0006:52, FF-03.5, FF-29.2: three tests prove less than they claim (the stub's /readyz always answers 200; back_within accepts any non-200; FF-29.2 checks a placeholder is present, not that the password is absent). Add a not-ready mode to the stub; assert 503 then 200; assert the password is absent.
40. README:26, 0006:52, 0006:58, results.md:50: four figures do not match their sources ("twice" against eleven runs; 115 MiB against 113.4; "1 to 2 s" against a run over 8 s; "only exceptions" against more in policy.json).

## Round 20 detail suggestions (not applied)

### Scope and fitness for purpose

1. readiness.md, README.md, 0017: the open audit-trail choice (T-81) decides whether the chassis writes an audit row with each accountable change, yet readiness lists ten rulings and puts 0017 under Fixed. Add "How the audit trail is built (0017, T-81)" to both waiting tables, make Next step 1 "eleven decisions", and take "audit" out of readiness's Fixed row until it is ruled.
2. 0011, fitness-functions.md: R-11.4's snapshot route binds every publisher of state events from the first service, but its only check, FF-11.2, is deferred until a read model is declared. Add a conformance check of R-11.4 for each publisher, run from the first service; add S-6 and S-7 to 0011's Serves line.
3. 0025: FF-25.7 blocks on a script proving "every schema field holding personal data is marked", which a script cannot know. Check only that marks are well formed; move "every personal field is marked" to the review checklist.
4. 0022: FF-22.4 makes every service that checks permissions prove floor publishing (S-18) and admin-made roles (S-22). Keep outsider-refusal and five-second-revoke per service; move S-18 clauses to FF-26.4 and S-22 to the role owner's test.
5. 0017: the record is labelled Convention, but R-17.8 is a platform-wide choice that R-07.3 and R-11.4 rest on. Relabel 0017 as Architecture, or move R-17.8, R-17.9 and the T-81 options into a record of their own.
6. 0029, readiness.md: 0029 holds four decisions and two open option rows; readiness names only 0028 as holding too many. Move R-29.12 next to R-22.1, or into a record of its own, and list 0029 with 0028 among the known shape problems.

### Architect

7. 0022 R-22.9, R-22.10: a grant that leaves the row's content unchanged (the grant-again, or a re-grant) need not change the row's version, so a concurrent revoke commits over it. Add to R-22.9 "every grant, the grant-again included, raises the row's version in its transaction, even when nothing else changes"; add the no-bump variant to grants_model.py as a case that must fail. Models: evidence/models/open/grants_regrant_nobump.py, grants_nobump.py.
8. 0022 R-22.11, 0014 R-14.6: "OpenFGA's own time limit" and "Keycloak's own time limit" have no value, no config and no test, and a lock held that long delays a queued revoke against S-3's 5 s. Name and pin each product's setting; require lock wait plus read-back under S-3's bound; add a fault-injection test.
9. 0025 R-25.5 vs 0007 R-07.7: "first read the old topic to its end" loses versions while both topics are written. Delete that branch; a consumer of current state that changes topic always rebuilds. Model: evidence/models/open/topic_switch.py.
10. 0022 R-22.14 vs 0015 R-15.6, S-22: a thing shared straight with an admin-made role passes the check but is never listed. Either a role grants only on floors and projects, or R-22.14 also narrows by the caller's roles; FF-22.7 adds the case.
11. 0007 R-07.5, S-12: an attempt with no ending recorded counts against the message, so a power cut or a kill after the stop grace is charged to it. The drain records "stopped"; an attempt with no ending counts only if the host's boot id and the container's start are unchanged.
12. 0025 R-25.4, 0010 R-10.5, 0007 R-07.7: nothing says what a consumer of history does when it starts to handle a type it used to skip; its inbox has recorded the skipped ids, so a re-read drops them as repeats. Record the skip as an outcome that does not count as a repeat for a type the consumer now handles.

### Operator

13. 0003, 0028: FF-03.7 after first install, and FF-28.2's full-limit run, have nowhere safe to put load on the live host (the chassis refuses every tenant but the deployment's, so test traffic lands in the real audit trail, topics, OpenFGA and Keycloak). Run both only in a separate Compose project with its own volumes, credentials and key folders while the live project is stopped; add an apply subcommand that removes that project.
14. 0018, 0028: nothing alerts when the host's one-minute report stops, and it is the only source of container health, Postgres and Kafka reachability and disk fullness. Add "host report absent for two minutes" to R-18.4 and FF-18.2.
15. 0028: reaching a release several versions on needs every intermediate release's images, but nothing keeps them in the registry. In R-28.17, tag every image and bundle a release pins with the release number, and forbid registry clean-up of tagged versions.
16. spike-nightly.yml, 0003: FF-03.3's "row written just before the restart" cannot fail, because the connector publishes row 776 before the restart. Pause the connector first, resume it once the containers are back, then require row 776.
17. 0003, 0011, 0025: R-03.12's closed list gives no way to rebuild a read model on demand (R-11.5 says "at any time"), nor to move a sequential consumer past a version that was never parked. Add both commands to R-03.12 and FF-03.8.
18. 0003, 0028: the host's Docker Engine, Compose plugin and kernel are relied on but neither pinned nor in the tested list. Add them to R-28.2's tested list; have apply's check warn on any other version; state whether automatic updates may restart Docker.
19. 0004, results.md: both budgets reproduce. But "one ordinary connection per connector" is probably low (with heartbeat.action.query Debezium likely opens a second), leaving about 65; "1.5 GiB" limits are 1500 MiB (1.46 GiB); "two thirds" stands for 66 to 76 percent. Group pg_stat_activity by application_name in the spike and set the template's default pool from that count.
20. 0028, spike-nightly.yml: the two disagree on where FF-28.2 runs (a standard runner, or a larger one). Pick one and say it in both.
21. 0028: R-28.6 has no step for OpenFGA's datastore migration, which every OpenFGA upgrade needs. Add it after OpenFGA's database and before OpenFGA, under the host lock.
22. 0016: Docker's json log files are owned by root, so the Collector must run as uid 0, and neither R-16.6 nor policy.json says so. List the Collector's user in both.

### Security

23. 0022, 0026, 0015: R-22.17 says what 0026 rules for files holds for every application's things, but its checks leave out R-26.6's first-release bans, so a project manager can share an application's project-homed thing with one person or publish it to their own personal floor. Add to R-22.17 "in the first release a thing homed in a project is never related straight to a person or to a personal floor"; add both cases, done by a manager, to FF-22.4.
24. 0029, 0003, 0006: Docker passes a lookup for a name with no container behind it to the host's resolver, so while `edge-auth` or a service is stopped something outside the host can answer for its name, and the gateway sends every session cookie to `edge-auth` by name. Make every network except the gateway's outside-facing one `internal`; have the gateway call `edge-auth` at its fixed identity address; check in FF-29.2 and compose-policy that an absent service's name resolves nowhere.
25. 0006, 0027: R-06.10 exempts `edge-auth`'s sign-in routes from all response hardening, not only Set-Cookie removal, so an error page there could run script on the platform's origin. Give sign-in routes the same no-type-guessing header, run-nothing policy and no-store, letting through only their own cookies, or rule that they answer only with redirects; check in FF-27.2.
26. 0006: Kong matches route paths by prefix, so R-06.11's "only the paths a sign-in needs" also routes paths beneath them. Generate anchored routes; have FF-06.7 assert the set of routed Keycloak paths equals the allowlist.

### Consistency and testability

27. 0026, 0006: FF-26.6 would pass even if R-26.8 were broken: Kong buffers request bodies by default and past 8 KB writes them to temp files on the gateway container's disk, where R-26.12's free-space floor does not reach. R-06.7 requires `request_buffering: false` on upload routes; FF-26.6 checks that setting and that no temp file grows during a large upload.
28. 0017, 0025: R-17.8 says a change published in two schema versions appears in the audit trail once, but the spike puts the schema version inside the type. R-25.2 states that `type` carries no schema version (it is in `dataschema`); FF-25.7 checks it.
29. 0021: FF-21.1 checks only for a leading tenant column; R-21.2 also requires the tenant to lead the primary key and every unique key. Add that to FF-21.1's query.
30. consistency.md T-37: marked Closed, but it is settled by R-10.6, which depends on R-22.11 (provisional). Mark it "Closed if ruled", or merge it into T-64.
31. 0001, 0015, 0025, 0007: R-15.2's list of what a service declares leaves out the terms it owns (R-01.1), each consumer's kind (current state or history), and declared egress. Add all three.
32. 0028: R-28.11 runs migrations in one transaction, while squawk's default rules require CREATE INDEX CONCURRENTLY. Say so in R-28.11 and name the squawk rule FF-28.6 turns off.
33. compose-policy.mjs: a non-host external network passes, so another Compose project's containers can join the platform network. Refuse any external network not listed in the policy file.
34. compose-policy.mjs, checkConnectors: connector values are never checked against SECRET_VALUE, so a password embedded in a URL passes. Apply SECRET_VALUE to every connector value.
35. master-adr-check.mjs: a rule counts as unruled only if its record's Status line contains "proposed" or "provisional". Add a `Proposed rules:` field to Status and read it, instead of matching words.
36. master-adr-check.mjs: the conversation patterns are case-sensitive and miss contractions ("In my view", "I'd"). Add the `i` flag and those patterns.
37. 0006 FF-06.7, fitness-functions.md: FF-06.7 says section 6 checks "the response headers" but it never checks script-typed responses, replaced trace and correlation ids, or an undeclared route answering 404; the "Runnable today" table leaves out FF-06.3, FF-07.7 and FF-29.5. List exactly what section 6 checks; add the three.
38. evidence/models/kc_late_landing.py: its docstring cites `late_enable.py`, which no longer exists. Correct the reference.

## Round 21 detail suggestions (same text as round 20; not applied)

### Scope and fitness for purpose

1. 0028: the options table sets "Compose alone" aside partly because it "runs again on every up", but R-28.7 makes every apply step safe to run twice, so the cheapest shape is not weighed honestly. Add a hybrid row: Compose one-shot containers for the idempotent steps (roles, topics, access rules, connectors, model) and a small host script only for credentials, removal flags and undo, with its real costs including R-03.2's one-at-a-time rule.
2. 0003: after any limit change FF-03.7 puts 30 minutes of write load on the live host, leaving made-up rows in the one tenant's databases, topics, version tables and audit trail. After the first install, run only read load with the gateway shut, or make the check Warn and rely on FF-03.6; say write load runs before install only.
3. 0003, 0004, 0010, 0016, 0028, 0029: about 25 checks run "on the walking skeleton", which no record, README or readiness defines. Define it once in 0028: what it holds, where it runs, and which checks need the host's full limits.
4. 0017: the record is labelled Convention, yet R-17.8 is a first-order choice. Relabel it Architecture, or move R-17.8 into a record of its own.
5. 0029, readiness.md: 0029 holds at least four decisions but readiness names only 0028 as bundled. List 0029 among the known shape problems, or split R-29.8, R-29.9 and R-29.12 into a record for service-call authorisation.
6. README.md: "Each store has its own stop" overstates the records. Write "Uploads and replication slots have a stop; Kafka keeps by time, telemetry has none, and nothing adds them up."
7. 0022: two clauses of R-22.13 have no check (audited refusals capped at one a minute; list-filter checks not audited). Add both to FF-22.8.
8. 0015, 0023, 0027, 0028: the front end and the APIs share one origin, but no rule reserves the front end's paths. Reserve `/v1/` for services; add to R-15.6 that a declared outside path overlapping a hand-written route fails generation.
9. consistency.md, 0020: 0020 serves no scenario and has no tension recorded against C-2, unlike 0008 and 0019. Add "0020 and C-2, Accepted".
10. 0003, 0010, 0014, 0026: no record says where recurring jobs run (outbox pruning, the upload sweep and orphan scan, the one-time-password sweep). State in R-03.4 that scheduled jobs run in the service process, through a chassis scheduler, inside its limits.

### Operator

11. 0028 (R-28.9, R-28.10, R-28.11, R-28.16): a row-change job may run across several applies, and nothing stops the next release, which removes the old column, from being applied while it still has rows to move. R-28.16 records an apply as finished only once its row-change jobs report nothing left; apply refuses the next release, and any marked removal, until then; add to FF-28.3.
12. 0011 R-11.5, 0003 R-03.12, 0028 R-28.15: R-11.5 says a read model "can be rebuilt from empty at any time", but no operator command rebuilds a read model or the permissions service's store, so relationships planted with a leaked OpenFGA key have no repair. Add "rebuild a read model, or the permission store, from the owners' snapshot routes" to R-03.12 and FF-03.8; state whether the rebuild keeps the store id R-28.16 checks.
13. 0028 R-28.9 vs 0003 R-03.2, 0004 R-04.5: the job takes the host's lock for one batch at a time, so its container can stay up between batches while an operator command starts beside it. Make each batch a separate container run, started and ended under the lock.
14. 0003 FF-03.7, 0028 FF-28.2, R-28.16: both tests run "on the host itself, before the first install", but the install test leaves a finished first apply behind and no subcommand resets a host. State that the install test on the host is the first install and FF-03.7 follows it in a quiet hour, or add a reset subcommand.
15. 0004 R-04.5, FF-04.4: FF-04.4 compares the pools with max_connections alone; results.md also takes off 3 superuser-reserved connections and the supervisor's. Sum against max_connections minus superuser_reserved_connections; name the supervisor's connection in R-04.5.
16. spike-nightly.yml (FF-03.3): row 776 is on the topic before the daemon restart, so the check cannot fail. Pause the connector through Connect's REST interface, write 776, restart the daemon, resume the connector, then require 776.

### Security

17. 0006, 0024, 0026: the one-origin defence rests on gateway Lua that rewrites a denylist of response types, which the spike never built, and R-24.8's `script-src 'self'` trusts every API and download URL; FF-06.7 says the response headers are "checked now". Limit script, style and worker sources in R-24.8 to the front end's asset path; have R-06.10 let through only listed types and send the rest as application/octet-stream; add the case to the spike and correct FF-06.7.
18. 0022, 0011: FF-22.4 and FF-11.3 pass on a broken route that answers 404 or 500 to everyone. Fill path parameters from the fixture; for each route require that a member's identical request returns the strings, and fail when none does.
19. 0014, 0027: R-14.6 fixes the order of the stores for a disable, but not when sessions end; if the Keycloak call fails the sessions keep refreshing. `edge-auth` ends the person's sessions and refuses new ones as soon as it takes the disable, before it calls Keycloak; FF-14.1 runs a disable with Keycloak failing.
20. 0015, 0026: R-15.6 makes an attachment visible to whoever sees its file, so publishing a project file publishes the project's internal comments. Allow an attachment's viewing relation to be the file's intersected with its own home's.
21. 0006, 0027: R-06.10 exempts `edge-auth`'s sign-in routes from the gateway's whole header set, so the sign-in callback runs without the policy or the no-sniff header. Keep Set-Cookie on those routes but apply the policy; have sign-in routes answer only with redirects; FF-27.3 uses Keycloak's own host name as its foreign origin.
22. 0003, 0014, 0028: one-time passwords written to the credentials folder by the reset and the first apply have no removal rule, and that folder is backed up. Apply's check subcommand deletes each file once the password is changed or expired; backups skip these files.
23. 0029, 0012: the exchange proof names the route to be called, but the issued token is not bound to that route, so the check adds nothing beyond the callee's own R-29.4 list. Carry the route in the exchanged token, or drop it from the proof.
24. S-19, 0029: S-19's exception ("a person whose request the service is handling") is narrower than R-29.11, under which a person's token works at declared callees for up to two minutes after the request ends. Reword S-19 to match.

### Consistency and testability

25. compose-policy.mjs: a network with `driver: macvlan` passes (FF-03.1, FF-06.3); so do `security_opt: ["seccomp=/etc/docker/allow-all.json"]` and `["label=type:spc_t"]`, and Kafka with the exit-on-out-of-memory flag in a variable the image never reads. Refuse any network driver other than bridge; refuse a seccomp, apparmor or `label=type:` value other than the default; look for the JVM flag only in each image's own variables.
26. consistency.md T-37: marked Closed, yet for permission writes it rests on R-22.11, which is provisional. Mark it "Closed if ruled", or narrow it to state events.
27. master-adr-check.mjs: a tension resting on an accepted rule that itself cites a proposed rule is never caught. Count as proposed any rule whose row cites a rule of a proposed record.
28. 0017 R-17.8 and 0010 R-10.5 (T-36): "a change published in two schema versions is in it once" holds only if `type` leaves out the schema version. Add a sentence to R-25.2 putting the schema version in `dataschema`, or drop repeats by source, subject and aggregate version.
29. 0028 FF-28.6: refuses only INSERT, UPDATE, DELETE and COPY; MERGE, TRUNCATE, a DO block and a volatile column default all pass. Parse the SQL, allow only DDL, refuse volatile defaults and procedural blocks.
30. 0014 FF-14.3: the cell says Keycloak "is on no network that any service but edge-auth joins", but the script only checks who else is on identity. Add a fixed rule that Keycloak joins identity only (likewise MongoDB its own network, Connect admin only).
31. 0028 R-28.15 and FF-28.9 against README and R-29.5: changing one Kafka password with a generated user list (PLAIN) needs a broker restart, not only "whatever holds it". Say so, or make SCRAM a condition of R-28.15.
32. 0006 R-06.11 and FF-06.7: Kong's plain paths match prefixes, so `/auth/device` is routed. Anchor the routes and add a test that it returns 404.
33. 0009 R-09.9 and FF-09.4: the exception names only "making or disabling an account", while R-14.6 also removes, re-enables and confirms accounts. Name every R-14.6 operation in R-09.9 and T-69.
34. 0012 implementation note: "`@fastify/jwt` does the validation half only" is untrue; it also signs. Give the real reason for jose: the key-folder lookup by key id and the several token kinds.

### Architect

35. 0007, 0011, 0022, 0028: R-07.7, R-25.5 and R-28.11 send the permissions service to "rebuild" like a read model, and the only rebuild defined (R-11.5) starts with an empty record of what it has seen, which breaks R-22.11 and lets a late outbox grant undo a revoke. Say in R-22.11 that its rebuild only fills through the version compare, never clearing OpenFGA or its versions.
36. 0007, 0025, 0011: a redriven row, or a discard's snapshot fetch, is applied while the partition keeps flowing for that thing, but R-25.8 and R-11.2 never make compare-and-write one step, so a thing can go back a version. Say in R-25.8 that apply is one conditional write on the held version. Model: redrive_race.py.
37. 0011, 0022: the snapshot's relationship number is "the last grant or revoke whose own change committed", which does not say whether R-22.10's grant made again counts. Say "the last grant, one made again included, or revoke whose transaction committed" in R-11.4 and R-22.8. Model: discard_regrant.py.
38. 0025: R-25.5 lets a consumer read the old topic to its end and switch, but two topics share no position. Say "then reads the new topic from its earliest record". Model: topic_switch.py.
39. 0007, 0020: R-07.5 counts as the message's fault everything outside R-20.1's list, so the consumer's own transient database errors and a container replaced mid-message park healthy events. Retry those in place uncounted; record a drained SIGTERM as a non-counting ending.
40. 0003, 0006, 0028, 0011: nothing defines /readyz, yet the gateway cuts every route of a service not ready and apply waits on it. Say in 0003 that /readyz covers config, own database and key folder only.
41. 0022: R-22.14 narrows by floors and projects from a list call that stops silently at 1000 results or three seconds. A capped answer fails the request; FF-22.7 tests a caller above the cap.
42. 0028, 0029, 0015: after an undo, or a release leaving a service out, apply must write a model holding types no release file holds. Apply keeps each module it last wrote, writes the release's plus the kept ones, and R-29.10 compares with that set.

## Round 22, on the records as ruled (20 Nov 2026)

Five reviewers read the records after the owner's rulings. Four direction findings came back, which were three distinct issues, and about thirty detail findings. The three direction issues and the detail findings that the rulings caused were fixed in the records. These were not applied:

43. 0028: define a shut gateway as Kong published on loopback only, so the operator can sign in and run a smoke test before confirming; list apply's checks (health, FF-10.7, FF-29.8, each image's smoke command). Now an open question in 0028.
44. 0029, 0020, 0007: the chassis should treat a refusal of its own service token as "away", so a message is not parked when a callee holds an older key folder. R-28.6 now writes the key folder before any service starts, which covers an apply.
45. 0029: an optional, unverified `for` claim on a service's token, recorded in audit records as "on behalf of". R-29.8 now records such a change as the calling service's, tied to the request by the correlation id.
46. 0011, 0029: let the owner of a snapshot route name its readers; today any service that declares the call reads every thing in bulk.
47. 0029: the shared OpenFGA key can delete the store, and only a full undo brings it back.
48. scripts/compose-policy.mjs: a named volume whose `driver_opts` device is an NFS export passes as a path inside the project. Treat any `driver_opts.type` that is not a bind as a host path outside the project.
49. scripts/master-adr-check.mjs: one fitness row judged by a person can cover a whole record's rules and still be marked Block. Refuse a range that spans a record, and read reviewer wording as Review.
50. capacity-spike/results.md: budget the supervisor at 256 MiB until it is measured; the spike's is a short shell loop at 64 MiB. Line 34 says "about four minutes" where the output says three.
51. T-24: run FF-03.7 (ten services at real limits) before the first services are scoped, not before the first install.
52. Accepted costs the reviewers would still challenge: GrowthBook and MongoDB take 0.8 to 1.0 GiB and serve no scenario (T-19); the chassis in its own repository (T-49); every release shuts the platform and copies the whole Postgres server and file volume onto a disk with no budget (R-28.11, T-45); an application calling a platform service as itself skips the person checks of R-22.17 and R-26.6.
