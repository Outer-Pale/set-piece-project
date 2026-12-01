# API Coverage — OpenFGA HTTP API (server v1.23.0) and the fga CLI (v0.9.0)

> Full coverage by default. Opt-outs are explicit, reasoned decisions.

OpenFGA's HTTP API, as used by `chassis-authz` (05-10 to 05-14, through the chassis outbound client, no `@openfga/sdk`, CONTEXT D-09), `permissions` (05-25, 05-27, through `@outer-pale/chassis-authz/write`), `fga-init` (05-18) and the CI jobs (05-23, 05-28, 05-29):

| capability | decision | reason |
|---|---|---|
| POST /stores/{id}/check (Check) | INTEGRATE | |
| POST /stores/{id}/batch-check (BatchCheck) | INTEGRATE | |
| POST /stores/{id}/list-objects (ListObjects) | INTEGRATE | |
| POST /stores/{id}/write (Write with on_duplicate / on_missing ignore) | INTEGRATE | |
| GET /stores (ListStores, by name) | INTEGRATE | |
| POST /stores (CreateStore) | INTEGRATE | |
| GET /stores/{id}/authorization-models (ReadAuthorizationModels, latest) | INTEGRATE | |
| POST /stores/{id}/authorization-models (WriteAuthorizationModel) | INTEGRATE | |
| GET /healthz | INTEGRATE | |
| GET /stores/{id}/authorization-models/{model_id} (ReadAuthorizationModel) | OPT-OUT | not needed: services pin the model id from generated/fga.env and never read the model |
| POST /stores/{id}/read (Read tuples) | OPT-OUT | not needed yet: the CI tests read tuples through Check; reconciliation W-5 that would list tuples is after the skeleton |
| GET /stores/{id}/changes (ReadChanges) | OPT-OUT | not needed yet: reconciliation W-5 is after the skeleton (CONTEXT Deferred Ideas) |
| POST /stores/{id}/expand (Expand) | OPT-OUT | not needed: no API explains a decision to callers; checks only (C0008 Z-1 to Z-7) |
| POST /stores/{id}/list-users (ListUsers) | OPT-OUT | not needed: no route lists who can access an object in this phase |
| POST /stores/{id}/streamed-list-objects | OPT-OUT | not needed: lists stay under 1000 results and use ListObjects (RESEARCH Pattern 2) |
| GET/PUT /stores/{id}/assertions/{model_id} | OPT-OUT | not needed: model assertions live in model.test.fga.yaml run by `fga model test` |
| GET /stores/{id}, PATCH /stores/{id}, DELETE /stores/{id} | OPT-OUT | explicitly out of scope: fga-init never renames or deletes the setpiece store (D-30) |
| Contextual tuples on Check | OPT-OUT | explicitly out of scope: the floor is not added as a contextual tuple (D-10; M0021 outranks C0008) |
| Conditions (ABAC) | OPT-OUT | not needed yet: no model module defines a condition |

The `fga` CLI v0.9.0, as used in the init image, template-check and the `fga` workflow:

| capability | decision | reason |
|---|---|---|
| fga model write --file fga.mod (modular models) | INTEGRATE | |
| fga model test --tests | INTEGRATE | |
| fga store create / list | OPT-OUT | not needed: fga-init finds and creates the store over the HTTP API with curl and jq |
| fga tuple write / read / delete | OPT-OUT | explicitly out of scope: only permissions writes relationships, through chassis-authz (D-19) |
| fga query check / list-objects | OPT-OUT | not needed: checks go through chassis-authz |
| fga model transform | OPT-OUT | not needed: the generator composes model.json with @openfga/syntax-transformer (05-21) |
