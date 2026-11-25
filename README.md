# set-piece-project

The overall project repository for Setpiece. It holds the design and decision records (`docs/`), the epic folders (`epics/`), the process docs (`docs/process/`) and the scripts that check them. It holds no product code.

## Code lives in its own repositories

As master ADR 0002 decides, code goes in separate repositories under the `Outer-Pale` org. They will be **public**, and Harry chose the names on 25 Nov 2026:

| Repository | Holds | Status |
|---|---|---|
| `Outer-Pale/chassis` | the `@outer-pale/chassis-*` packages, the service template, the reusable workflows (design: `<chassis repo>`) | not created yet |
| `Outer-Pale/setpiece` | the platform's services and their contract packages (design: `<platform repo>`, the "Setpiece repository") | not created yet |
| one per application | each product application | after the skeleton |
