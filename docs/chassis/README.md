# Microservice chassis · design in progress

This folder is the working design for the microservice chassis. **Nothing here stands yet.** Every record and the standard are open to change until Harry accepts the design as a whole. Every record's status is Proposed. "Accepted in drafting" on a Status line means Harry ruled on that record while it was being drafted; the ruling can still change.

| Thing | Where |
|---|---|
| Decision records, one file each | `adr/` (see `adr/README.md` for the format and the checks) |
| Reference review, not a decision | `adr/reference/` |
| All records in one file, generated; never edit by hand | `adr-combined.md` |
| Requirements traced to the records | `chassis-requirements.md` |
| Service collaboration standard (Draft) | `standards/service-collaboration-standard.md` |

The platform-wide decisions are in `docs/adr/`. Where they disagree with a record here, they win; ten records here are flagged for rework after the move to Docker Compose.

Reviews, open questions and proposed changes are in `epics/E01-design-the-service-chassis/notes/`.
