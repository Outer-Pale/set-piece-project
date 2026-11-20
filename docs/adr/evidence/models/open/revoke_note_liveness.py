"""R-22.10: a revoke's note is put right 'when it starts again'. What if putting it right fails
without a crash (the grant-again transaction fails, e.g. the database blipped, which is also what
failed the revoke's own transaction)? No crash budget is spent, so the note waits for a restart that
never comes. Check (liveness at the end): owner says granted => OpenFGA allows, or something is left to do.
"""
from typing import NamedTuple
import sys
from pathlib import Path

# The shared explorer and the kept models are one folder up.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from explore import run

class S(NamedTuple):
    member: bool; access: bool; fga: int; seq: int
    phase: str        # new, noted, called, restate, done
    note: bool; outbox: frozenset; db_faults: int; crashes: int; timer_ran: bool

INIT = S(True, True, 1, 1, "new", False, frozenset(), 2, 0, False)

def write(s, v, allow):
    return s if v <= s.fga else s._replace(access=allow, fga=v)

def make_steps(timer: bool):
    def steps(s):
        if s.phase == "new":
            yield "revoke-note", s._replace(seq=s.seq + 1, note=True, phase="noted")
        if s.phase == "noted":
            yield "revoke-call-applied", write(s, s.seq, False)._replace(phase="called")
        if s.phase == "called":
            yield "revoke-commit", s._replace(member=False, note=False, phase="done")
            if s.db_faults:
                yield "revoke-txn-fails(db-blip)", s._replace(db_faults=s.db_faults - 1, phase="restate")
        if s.phase == "restate":
            n = s.seq + 1
            yield "grant-again-commits", s._replace(seq=n, outbox=s.outbox | {n}, note=False, phase="done")
            if s.db_faults:
                yield "grant-again-txn-fails(same blip); request already failed, handler returns", s._replace(phase="done", db_faults=s.db_faults - 1)
        for v in s.outbox:
            yield f"outbox-grant-{v}", write(s, v, True)._replace(outbox=s.outbox - {v})
        if s.note and s.phase == "done":
            if s.crashes:
                yield "restart-puts-note-right", s._replace(phase="restate", crashes=s.crashes - 1)
            if timer:
                yield "timer-puts-note-right", s._replace(phase="restate")
    return steps

def final(s):
    if s.member and not s.access:
        return "owner says granted, OpenFGA refuses, and only a future restart would mend it"
    return None

if __name__ == "__main__":
    run("Noted revoke whose putting-right fails without a crash (R-22.10)", [
        ("R-22.10 as written: notes mended at start-up only", False, (INIT, make_steps(False), lambda s: None, final)),
        ("notes also mended on a timer", True, (INIT, make_steps(True), lambda s: None, final)),
    ])
