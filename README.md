# set-piece-project

The Setpiece repository. It holds the platform's services and their contract packages, alongside the design and decision records (`docs/`), the epic folders (`epics/`), the process docs (`docs/process/`) and the scripts that check them.

## Where the code lives

As master ADR 0002 decides, the platform's services are built here, and the chassis and each application have repositories of their own under the `Outer-Pale` org. Harry chose the names on 25 Nov 2026, and on 30 Nov 2026 made this repository the platform repository:

| Repository | Holds | Status |
|---|---|---|
| `Outer-Pale/chassis` | the `@outer-pale/chassis-*` packages, the service template, the reusable workflows (design: `<chassis repo>`) | released as packages on GitHub Packages |
| `Outer-Pale/set-piece-project` (this repository) | the platform's services and their contract packages (design: `<platform repo>`, the "Setpiece repository") | services and platform built through Phase 6 |
| one per application | each product application | after the skeleton |
