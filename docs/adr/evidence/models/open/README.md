# Counterexamples for suggestions not yet applied

Each model here backs a detail suggestion in `../../review/open-suggestions.md`. They are not part of `scripts/selftest.mjs`.

Run one with `python <file>` from this folder. Most print the current wording failing and the suggested wording holding, and exit 0.

Three exit 1 and print UNEXPECTED on purpose: `crash_past_limit.py`, `grants_nobump.py` and `grants_regrant_nobump.py` take the design as decided, change one assumption the rules do not state, and show it then fails.

| Model | Suggestion it backs |
|---|---|
| `revoke_note_liveness.py` | Open revoke notes are put right on a timer as well as at start-up (R-22.10) |
| `late_past_limit.py`, `crash_past_limit.py` | Waiting out OpenFGA's request time limit does not bound when a write lands; re-send the same write until it answers (R-22.11) |
| `grants_nobump.py`, `grants_regrant_nobump.py` | Every grant, the grant made again included, raises the row's version (R-22.9) |
| `discard_regrant.py` | The snapshot's relationship number counts a grant made again (R-11.4, R-22.8) |
| `redrive_race.py` | Applying an event is one conditional write on the held version (R-25.8) |
| `topic_switch.py` | A consumer that moves to a new schema topic reads it from its earliest record (R-25.5) |
