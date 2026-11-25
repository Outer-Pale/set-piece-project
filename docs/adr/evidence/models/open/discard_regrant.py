"""discard_model.py leaves out a revoke whose call fails, which R-22.10 answers with a grant made again.
Start: owner granted at 2, OpenFGA granted at 2. A revoke is noted (3) and its call takes effect while the
caller sees a failure, so the owner grants again (4); that grant's direct call is lost and its outbox copy is
parked. The operator discards it, and the users service applies what the snapshot route says.
  counted    : the snapshot's number includes the grant made again (its transaction committed)
  not counted: the snapshot gives the last grant or revoke that changed the relationship (R-11.4's
               "whose own change committed" read as a change of state; the grant made again changes none)
"""
from typing import NamedTuple
import sys
from pathlib import Path

# The shared explorer and the kept models are one folder up.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from explore import run


class S(NamedTuple):
    member: bool
    done_no: int      # number the snapshot route reports
    seq: int
    access: bool
    fga: int
    phase: str        # start, noted, failed, regranted, discarded
    note: int


INIT = S(True, 2, 2, True, 2, "start", 0)


def write(s, n, allow):
    return s if n <= s.fga else s._replace(access=allow, fga=n)


def make(counted: bool):
    def steps(s: S):
        if s.phase == "start":
            yield "revoke-note-3", s._replace(seq=3, note=3, phase="noted")
        if s.phase == "noted":
            yield "revoke-call-applied-caller-sees-failure", write(s, 3, False)._replace(phase="failed")
        if s.phase == "failed":
            n = s.seq + 1
            yield f"grant-again-{n}-commit-direct-call-lost-outbox-parked", s._replace(
                seq=n, note=0, done_no=n if counted else s.done_no, phase="regranted")
        if s.phase == "regranted":
            yield f"discard-applies-snapshot-granted@{s.done_no}", write(s, s.done_no, s.member)._replace(phase="discarded")
    return steps


def inv(s):
    return "OpenFGA allows what the owner says is revoked" if s.access and not s.member else None


def final(s):
    return "owner says granted, OpenFGA refuses, nothing left to deliver" if s.member and not s.access else None


if __name__ == "__main__":
    run("Discard of a parked grant made again after a failed revoke (R-22.8, R-22.10, R-11.4)", [
        ("snapshot number counts the grant made again", True, (INIT, make(True), inv, final)),
        ("snapshot number counts only changes of state", False, (INIT, make(False), inv, final)),
    ])
