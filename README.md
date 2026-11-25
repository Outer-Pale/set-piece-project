# set-piece-project

The overall project repository for Setpiece. It holds the design and decision records (`docs/`), the epic folders (`epics/`), the process docs (`docs/process/`) and the scripts that check them. It holds no product code.

## Code lives in its own repositories

As master ADR 0002 decides, code goes in separate repositories under the `Outer-Pale` org. They will be **public** (Harry, 25 Nov 2026):

| Repository | Holds | Status |
|---|---|---|
| the microservice chassis | the `@outer-pale/chassis-*` packages, the service template, the reusable workflows (design: `<chassis repo>`) | not created yet; name to be chosen |
| the core platform monorepo | the platform's services and their contract packages (design: `<platform repo>`) | not created yet; name to be chosen |
| one per application | each product application | after the skeleton |
