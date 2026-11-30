## Conflict Detection Report

### BLOCKERS (0)

### WARNINGS (0)

### INFO (8)

[INFO] Auto-resolved: ADR 0020 circuit breaker is on by default for every target
  Found: docs/adr/0020-circuit-breaker.md (locked, Accepted 20 Nov 2026) has an "Assumed" section reading the breaker as on by default for every target, against the alternative of keeping chassis ADR 0016 part 16.4 (available, switched on per target). docs/adr/0029-alerting.md lists "a circuit breaker is open" as a day-one alert, which assumes breakers are active.
  Note: Harry confirmed on 30 Nov 2026 that the breaker is ON BY DEFAULT for every target, as ADR 0020 is written. Recorded as a resolved decision in .planning/intel/decisions.md (ADR-0020). Roadmap work may schedule the breaker as on by default. Still open inside the record, and not a gate: starting thresholds (failure rate, calls measured over, pause before retrying). The source file's Status line still says one reading is assumed; it has not been edited.

[INFO] Cross-reference cycle resolved
  Found: docs/process/overnight-project-instructions.md listed docs/process/epic-kickoff-prompt.md in its cross_refs, and the kickoff prompt listed the instructions file back.
  Note: Harry dropped the kickoff prompt's back-link on 30 Nov 2026. The reference graph is now acyclic (instructions to kickoff prompt; dry-run-E03 to instructions). Cycle detection re-run over all 33 classifications found no cycle. Both process docs are synthesized into .planning/intel/context.md.

[INFO] No LOCKED-vs-LOCKED contradiction among the 29 master ADRs
  Note: All 29 records in docs/adr/ are Accepted and locked. Passes found no contradiction on the same scope. Related pairs checked: ADR 0006 and ADR 0012 (Kong's own token plugins are not used, and ADR 0006 itself says its OIDC question no longer matters); ADR 0008 and ADR 0023 (gRPC is the exception, REST the default); ADR 0004 and ADR 0019 (MongoDB is for GrowthBook only; services still use Postgres); ADR 0016 and ADR 0018 (ADR 0016 leaves storage undecided, ADR 0018 carries VictoriaMetrics from the chassis record without changing it); ADR 0020 and ADR 0029 (breaker on by default, breaker-open alert on day one: consistent).

[INFO] Chassis reversals are not conflicts
  Note: Per Harry's scoping, docs/chassis/ was excluded. Master ADRs 0003, 0006, 0007, 0010, 0015, 0020 and others reverse or rework chassis records; the master ADRs stand and these were not reported as conflicts.

[INFO] Auto-resolved: ADR wins over PRD on the front end decision record
  Note: docs/designs/setpiece-product-definition.md (18 Nov, not locked) says there is no decision record for the shell or the front end. docs/adr/0024-react-and-vite-front-end.md (20 Nov, locked) now decides the front end (React and Vite). The ADR is taken as current for the front end. The shell itself still has no decision record.

[INFO] PRD "eventually" items versus ADR first-release scope
  Note: The PRD lists applications built by other people and added to a running deployment as eventual goals and lists "how applications are installed" as a non-goal. docs/adr/0003-github-actions-and-docker-compose.md and docs/adr/0015-discovery-by-name-and-generated-declarations.md put run-time installation out of scope for the first release and say what to revisit. These are consistent, not competing.

[INFO] Build-plan sources are referenced but not ingested
  Note: docs/adr/0006-kong-api-gateway.md, docs/adr/0007-apache-kafka-for-events.md and docs/process/* cite epics/E01-design-the-service-chassis/notes/design-checkpoint.md (rulings R-0 to R-16, punch list P-1 to P-15, section 6 build plan and exit criteria) and checkpoint-scenarios.md as the next sources of authority. They were not in the ingested set, so the epic structure E03 to E09 (named in the process docs and the dry run) has no ingested source for its exit criteria. The roadmapper should treat the epic chain as an unverified index until those files are read.

[INFO] Repository scope and chassis dependency
  Note: docs/adr/0002-monorepo.md (updated 30 Nov 2026) names Outer-Pale/set-piece-project as the repository for the platform's services and contract packages, with the chassis in its own repository (Outer-Pale/chassis) and each application in its own. The synthesized intel scopes requirements to the platform build and records chassis work as an external dependency. The process docs agree (Outer-Pale/set-piece-project for docs, specs, plans and the platform's code; Outer-Pale/chassis for the epic's chassis work).
