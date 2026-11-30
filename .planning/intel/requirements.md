# Requirements (from PRD docs/designs/setpiece-product-definition.md)

Source status: work in progress, every ruling provisional (author Harry Burton, 18 Nov 2026). The PRD has no user stories and no formal acceptance criteria; "acceptance" below is quoted from the PRD where it exists and marked absent otherwise. Architecture and chassis decisions are out of scope for the PRD (non-goal) and are governed by the master ADRs in decisions.md. Chassis work (service chassis, template) is an external dependency in Outer-Pale/chassis; this repository's scope is the platform services and contract packages (ADR 0002).

## REQ-product-definition
- source: docs/designs/setpiece-product-definition.md (Goals vs. Non-Goals; Analysis, ideal end state)
- description: A written product definition and premise: what Setpiece is, who it is for, the premise, what is in and out for now. Setpiece is a base platform for a department or small business, sized for about 250 people, owned by Outer-Pale.
- acceptance: "a new person, or a new agent, reads one page and can say what Setpiece is, who it is for and what the first customer can do with it."
- scope: product documentation

## REQ-glossary
- source: docs/designs/setpiece-product-definition.md (Goals; Analysis item 2, 8)
- description: A glossary of the words users and admins see, one meaning per word, with a named owner. Words flagged as ambiguous: library, artifacts, workflow, app, object, resource; person, persona, work role, identity.
- acceptance: absent
- scope: product documentation

## REQ-example-journey
- source: docs/designs/setpiece-product-definition.md (The example journey; Success; Goals)
- description: A user signs in, opens "artifacts", and uploads a report into "alpha team reports". The upload screen comes from the library; the notification bar and menu come from the shell. If the library were removed, the report would still be in the platform's file browser. A few more journeys are to be added as the test of "foundation working" (which ones is open).
- acceptance: "The example journey runs end to end on a deployed customer." Files uploaded through the library remain in the platform's file browser if the library is removed.
- scope: platform build (end-to-end journey); depends on shell, library, artifacts, floors

## REQ-deployed-customer
- source: docs/designs/setpiece-product-definition.md (What this brief is for; Success; Key Decisions)
- description: One deployed customer with the foundation working and ready to build on. Each customer names its own platform (for example "Vortex", shown as "Vortex by Outer Pale Setpiece"); the first version needs only a stored platform name. Logo and theming are parked.
- acceptance: absent (success list not yet defined; the example journey is the natural test, per Analysis item 7)
- scope: platform build, deployment (host and runtime per ADR 0003)

## REQ-shell
- source: docs/designs/setpiece-product-definition.md (Overview; Analysis item 4)
- description: The shell is the common surround: notification bar, a menu that can be revealed, and a file browser. Each application shows its own screens inside it. "Host" means the application appears inside the shell, not that the shell runs it. What a user can always do from the shell in any application is open.
- acceptance: absent
- scope: front end (React and Vite per ADR 0024); a decision record for the shell and front end is noted as missing in the PRD (front end now covered by ADR 0024; shell not)

## REQ-applications
- source: docs/designs/setpiece-product-definition.md (Overview; Key Decisions)
- description: Applications plug in and take their look, behaviour and standards from the platform; an application adds only what is specific to its work. Applications may add to or deviate from the standard object model. Eventually: applications built by other people and added to a running deployment (parked; installation is a non-goal of the PRD and out of scope for the first release per ADR 0003 and ADR 0015).
- acceptance: absent
- scope: platform, application framework

## REQ-library-app
- source: docs/designs/setpiece-product-definition.md (The first application; Key Decisions; Analysis item 5)
- description: The first application is a library for uploading finished, published work, with the features that go with that. What it adds beyond the file browser is not yet stated. Open: whether the library is the same thing as Artifacts.
- acceptance: absent
- scope: first application (lives in its own repository per ADR 0002)

## REQ-floors
- source: docs/designs/setpiece-product-definition.md (The working model)
- description: Floors are a hierarchy like folders following the organisation: personal floor (seen only by you), team floors (teams can nest), department floor, organisation floor. A floor shows its work to itself and the floors below. A tool is available to a person because their floor has it. A person belonging to more than one floor is out of scope for now.
- acceptance: absent
- scope: platform domain model. ADR 0021 treats the floor as business logic above the chassis, an access scope inside a tenant.

## REQ-artifacts
- source: docs/designs/setpiece-product-definition.md (The working model; Artifacts)
- description: Artifacts are the main way work moves between floors: work in progress on your own floor, given to a team or department, then published to a floor above when accepted as truth. An artifact on a floor is visible to that floor and the floors below.
- acceptance: absent
- scope: platform domain model

## REQ-projects
- source: docs/designs/setpiece-product-definition.md (Projects; Rules added on 19 Nov 2026)
- description: A project is a lens on context and tools where joint work is done. Created by inviting people or parts of the structure; sits at the lowest floor joining everyone in it; the project decides who sees its work (not the floor); publishes outputs to floors with the right audience (privacy rule for releases not yet designed); may offer a release or view option to open an output more widely; may nest (roll-up to goals uncertain); marked complete when the final output is published.
- acceptance: absent
- scope: platform domain model

## REQ-personal-floor
- source: docs/designs/setpiece-product-definition.md (Rules added on 19 Nov 2026)
- description: The personal floor is the user's safe place. Work in progress in a project can be sent to the personal floor at any time, like downloading it, and the user may hold their own copy there and run their own projects on it. Open: whether that is a copy that can drift or the same thing seen in two places.
- acceptance: absent
- scope: platform domain model

## REQ-day-one-patterns
- source: docs/designs/setpiece-product-definition.md (Key Decisions, Day one stated 19 Nov 2026)
- description: Day one includes floors, artifacts and projects plus what supports them: roles, markings, classifications (areas), and "the other patterns a platform of this kind has" (list left open on purpose). Markings are labels on work such as sensitivity level or handling instructions; open whether a marking only labels or can also hide. Areas classify across resources and projects and are not floors. Intent is read as arriving later (author has not confirmed).
- acceptance: absent
- scope: platform domain model

## REQ-people-model
- source: docs/designs/setpiece-product-definition.md (Overview; People; Analysis item 2)
- description: A user has a person, a persona, a work role and an identity. Org admins manage the organisation's setup. Meanings of each word to a user and an admin are not defined.
- acceptance: absent
- scope: identity and permissions domain (see ADR 0014, ADR 0021, ADR 0022 for implementation decisions)

## REQ-standard-object-model
- source: docs/designs/setpiece-product-definition.md (Overview; Analysis item 6; Trade-offs)
- description: A standard object model that applications build on and may add to or deviate from. Org admins, or roles they create, manage its fields. Suggested way out: a fixed core that never changes plus admin-defined additions. No object has yet been described from a user's side.
- acceptance: absent
- scope: platform domain model. PRD notes admin-editable fields against build-time schemas as an open architecture item.

## REQ-agent-entry-point
- source: docs/designs/setpiece-product-definition.md (Goals; proposed doc set)
- description: An entry point for agents: reading order and which document wins in a conflict. Also proposed (not ruled): user journeys, shell brief, first application brief (library).
- acceptance: absent
- scope: product documentation

## REQ-intent (later)
- source: docs/designs/setpiece-product-definition.md (Intent; Key Decisions)
- description: Intent is part of context attached to a project (a manager's direction, project dates, organisational direction). Read as not day one; the author has not confirmed.
- acceptance: absent
- scope: platform domain model, deferred

## Out of scope for the PRD (non-goals)
- source: docs/designs/setpiece-product-definition.md (Out-of-Scope Non-Goals; Alternatives Weighed)
- Architecture and chassis decisions (E01); who builds a customer's bespoke workflows; who operates a deployment; where AI models and agents sit; how applications are installed; AI workflows, operators and app builders in the first definition; AUGUR as binding predecessor; sharing across spaces and communication beyond one deployment (parked); customer logo and theming (parked).
