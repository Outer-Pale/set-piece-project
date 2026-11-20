# Setpiece product definition and initial doc set

* **Author:** Harry Burton
* **Date:** 2026-11-18
* **Status:** Work in progress. This is a product design brief. Every ruling here is provisional and may change as the design matures.

## Overview

Setpiece is a base platform for a department or small business: an organisation that an off-the-shelf SaaS product does not quite fit, but that does not need company-wide data unification. It is sized for about 250 people.

**The premise.** Setpiece hides engineering and traditional products behind simple, domain-specific workflows for knowledge workers who are not technical. Palantir's products are the framing, with the data science hidden and a simpler interface. It is a framing, not something to copy.

**What a person gets:**

- One place to sign in, with a familiar interface that stays the same whichever application they are in.
- **The shell:** the common surround. It shows the notification bar, a menu that can be revealed, and a file browser. Each application shows its own screens inside it.
- **Applications** that plug in and take their look, behaviour and standards from the platform. An application only adds what is specific to its own work.
- **A standard object model** that applications build on, and may add to or deviate from where their work requires. Org admins, or roles they create, manage its fields.
- **Their own name on it.** Setpiece is the product, owned by Outer-Pale. Each customer names their platform, for example "Vortex", shown as "Vortex by Outer Pale Setpiece".

### The working model (author, 18 Nov 2026)

The premise is to keep context inside a structure that mirrors how people are organised in real life, so that they work digitally the way they work physically. The worker's chief concerns are value and lack of friction.

**Floors.** A hierarchy, like folders, that follows the organisation.

- **Personal floor:** your own workspace, seen only by you. Work in progress lives here.
- **Team floors:** teams can nest. Team A and Team B in Finance are two floors and neighbours.
- **Department floor:** the floor those teams sit in.
- **Organisation floor:** the top.

The higher the floor, the more authoritative and domain-specific the work on it.

**Artifacts.** The main way work moves between floors. People think in produced checkpoints and releases, not in a fully open process. A report starts as work in progress on your own floor. When it is done you give it to your team or department, who can then see it. When it is accepted as truth it is published to a floor above. An artifact on a floor is visible to that floor and the floors below it.

**Projects.** A project is a lens on context and tools, and it is where joint work is done.

- You set up a project and invite the people or parts of the structure you want in it.
- It sits at the lowest floor that joins everyone in it. A cross-department project sits at the organisation floor.
- Who can see its work is set by the project, not by the floor it sits on.
- A project publishes its outputs to floors, with the right audience for each. A privacy rule for these releases is expected and not yet designed.
- Projects can nest inside bigger projects, and may ultimately roll up to goals. This last part is uncertain.
- When the final output is published, the project is marked complete.

**Applications inside a project.** People work with an output application that suits the result (a visual one for a brief) and with analysis applications that belong to their domain. A tool is available to a person because their floor has it. Example: Ops runs a project and invites Finance analysts. The analysts use a financial analysis tool that only the Finance floor has. Their output is placed on the Finance floor but shared with the project, so Ops can use it. It is combined with other artifacts into the final brief.

**Intent.** Part of context, and a subject in its own right. It can be a manager's direction, a project leader's dates, or high-level direction from the organisation. It is attached to a project to give it context.

**Area.** A classification that runs across resources and projects. It is not the same as a floor. Ops is a floor; "land" and "sea" might be its areas. A floor says where people sit; an area says what the work is about.

**Rules added on 19 Nov 2026:**

- **The project decides who sees its work.** In the Ops example, Finance people outside the project do not see the analysts' output, even though it sits on the Finance floor. The reasoning: if they needed it, they would be in the project. A project may offer a release or view option to open an output more widely.
- **Your personal floor is your safe place.** At any time, work in progress in a project can be sent to your own floor, like downloading it. You may hold your own copy there. You can also run your own projects on your personal floor.
- **A person belonging to more than one floor** is a known gap and out of scope for now.
- **Markings** are labels on a piece of work such as its sensitivity level or handling instructions.

**Together** floors, projects, intent and area give the context, the purpose and the logical space for the work. People use natural language, not specific products.

**People.** A user has a person, a persona, a work role and an identity. Org admins manage the organisation's setup.

**The first application** is a library for uploading finished, published work, with the features that go with that.

**The example journey.** A user signs in, opens "artifacts", and uploads a report into "alpha team reports". The upload screen comes from the library. The notification bar and menu come from the shell. If the library were taken away, the report would still be in the platform's file browser.

**What this brief is for.** Deciding the first documents that say what the author wants, brief coding agents (one builder working with agents), record the design, and catch drift.

**Success.** One deployed customer with the foundation working and ready to build on.

## Analysis

Seven reviewers read the first version of this hypothesis with no knowledge of the conversation behind it. Most of what they raised was about architecture. Those points are listed at the end for the chassis epic (E01) and are not this brief's subject. The product-level findings are below.

### Product questions the hypothesis does not yet answer

1. **There is no written statement of what Setpiece is.** The repo has decisions about how services are built and one line of README. A person or an agent arriving cold cannot learn what the product does or who it is for.
2. **The words for people are not defined.** Person, persona, work role and identity are four words with no meanings given. It is not clear which of them a user sees, or what an org admin does with them.
3. **The words for places were not defined.** Since answered by the working model above: the places are floors, and "alpha team" is a team floor. What remains open is listed under the product questions.
4. **The shell is described by three parts, not by what it is for.** The notification bar, menu and file browser are named. What a user can always do from the shell, in any application, is not.
5. **The library's own value is not stated.** If the file browser already shows the file, what does the library add? "The features that go with finished work" needs a list.
6. **The standard object model has no example.** No object has been described from a user's point of view: what it is, which fields it has, and what an admin changing a field looks like.
7. **Success cannot pass or fail yet.** "The foundation working" has no list. The example journey is the natural test.
8. **Several words carry more than one meaning.** Library, artifacts, workflow, app, object and resource. Nobody owns the vocabulary.
9. **The doc set can itself become the over-build.** One builder with agents cannot keep a large suite of documents in step with the product.

### Trade-offs the product accepts, and ways out

- **Applications are free to deviate, but the product promises one familiar experience.** Way out: say what an application may never change (the shell, the words, how sharing works) and what it may add.
- **Admins shape the model, but users need it to stay predictable.** Way out: a fixed core that never changes, plus admin-defined additions.
- **Documents should stop drift, but more documents mean more to drift.** Way out: few documents, each tied to something that can be checked, such as a journey that either works or does not.

**Ideal end state:** a new person, or a new agent, reads one page and can say what Setpiece is, who it is for and what the first customer can do with it. The example journey runs end to end on a deployed customer.

### A product doc set that would do the four jobs

Proposed by the review, not yet ruled:

| Document | Job |
|---|---|
| Product definition, one page | What Setpiece is, who it is for, the premise, what is in and out for now |
| Glossary with a named owner | One meaning per word, in the words users see |
| User journeys | A handful of journeys like the upload example; these are the test of "foundation working" |
| Shell brief | What the shell always gives a user, and what an application supplies |
| First application brief: the library | What it is for and what it adds beyond the file browser |
| Agent entry point | Reading order, and which document wins in a conflict |

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * A written product definition and premise
  * A glossary of the words users and admins see
  * The example journey, and a few more, as the test of success
  * A description of the shell from the user's side
  * A brief for the library as the first application
  * An entry point for agents
* **Out-of-Scope Non-Goals:**
  * Architecture and chassis decisions (these belong to E01)
  * Who builds a customer's bespoke workflows
  * Who operates a deployment
  * Where AI models and agents sit
  * How applications are installed

## Alternatives Weighed

- **Keep AUGUR as the product or as a binding predecessor.** Rejected by author: AUGUR was a learning platform and nothing in it is binding.
- **The shell as the place applications are deployed and run.** Rejected by author: "host" means the application appears inside the shell, not that the shell runs it.
- **Files uploaded through the library belong to the library alone.** Rejected by author: the file must remain in the platform's file browser if the library is taken away.
- **Name the technical parts after the product.** Rejected by author: names must not depend on the product name, because each customer has its own name for the platform.
- **Treat this as an architecture exercise.** Rejected by author: this epic is product design.
- **Include AI workflows, operators and app builders in the first definition.** Rejected by author: out of scope for now.
- **A full document suite (requirements document, architecture, system design, technical document, task list).** Not ruled. The review recommends against it.

## Key Decisions & Staging for Next Steps

**Resolved in ideation (provisional):**

- Setpiece is the product, owned by Outer-Pale. AUGUR is not binding.
- Each customer names its own platform. A customer has its own configuration, which will include a logo and theming.
- The shell gives the common surround; each application shows its own screens inside it.
- Work uploaded through the library stays in the platform if the library goes.
- The first application is the library.
- Success is one deployed customer running the foundation.
- **Day one (stated 19 Nov 2026):** floors, artifacts and projects, plus what supports them: roles, markings, classifications (areas), and the other patterns a platform of this kind has. Intent was not named for day one, so it is read here as arriving later; the author has not confirmed that.
- Eventually: applications built by other people, applications added to a running deployment, one organisation per deployment, and deployments run by someone other than the author.

**Parked by the author.** Wanted eventually and left open on purpose. Nothing in the first version depends on them.

- Sharing of data and actions across the spaces in a deployment, and communication beyond one deployment.
- Customer logo and theming. The first version needs only a stored platform name.

**Product questions for the author, in rough order:**

1. The working model, now stated above, leaves these open:
   - When a project's work is sent to a personal floor, whether that is a copy that can drift from the original or the same thing seen in two places.
   - How work made inside a finished project gets reused, given that only its members can see it unless it is released.
   - How a marking sits beside the two existing rules (a floor shows its work to itself and below; a project decides who sees its work): whether it only labels a document or can also hide it.
   - What "the other patterns a platform of this kind has" covers. Left open on purpose while brainstorming; the product definition will want a rough list.
   - Whether intent is day one or later.
   - What "natural language, not specific products" means for a user in practice.
   - Whether the library is the same thing as Artifacts.
2. The words for people: what person, persona, work role and identity each mean to a user and to an admin.
3. What the shell always lets a user do, in any application.
4. What the library adds beyond the file browser.
5. One object from the standard model, described from a user's side.
6. Which journeys, besides the upload example, make up "foundation working".
7. Which documents from the proposed set to write first.

**Handed to the chassis epic (E01).** The review found these while reading the decision records. They are architecture, not product, and are listed so they are not lost. Identifiers refer to `epics/E01-design-the-service-chassis/notes/adr-review-findings.md`.

- "chassis" replaces "augur" in identifiers that ship (M6). Ruled by the author on 18 Nov 2026; the records are not yet amended.
- Contract packages cannot use the `@setpiece` scope (X6).
- A permanent web domain, named for Outer-Pale, is needed before the first service returns an error.
- "App roles" and admin-created roles against the rule banning role checks in code (0008 Z-4).
- "Floors" are in the accepted token, tenancy and permission models and were not part of this product description. Spaces that will share later fit a floor better than a tenant.
- Who owns an uploaded file, and which object store (M9).
- Admin-editable fields against build-time schemas.
- No decision record for the shell or the front end.
- Open chassis items under the first journey: delayed permission revokes (X1, Q1), paged permission-filtered lists (M5), proposed records 0020 to 0022.
- No stated machine size for about fifteen components; first install fails as written.
