# Architecture decision records

One file per decision, in Michael Nygard's format: **Status**, **Context**, **Decision**, **Consequences**.

- A record that holds several decisions numbers them `N.M` under **Decision** (for example `10.3` in ADR 0010). The options weighed for a sub-decision stay with it.
- The **Status** section also carries the project's own fields: `Batch` and `Reversal cost`.
- `0017` is a recorded gap: the app manifest was removed on 17 Nov 2026, to be revisited.
- `reference/` holds material that informed the decisions but decides nothing.

Run these from the repo root:

| Command | What it does |
|---|---|
| `node scripts/adr-check.mjs` | Fails if a record breaks the format |
| `node scripts/adr-build.mjs` | Rebuilds `docs/chassis/adr-combined.md` (add `--check` to fail when it is out of date) |
| `node scripts/adr-trace.mjs` | Checks `docs/chassis/chassis-requirements.md` against the records, both ways |
| `node scripts/adr-links.mjs` | Requests every cited link |

Edit the records, never the combined file.
