"""R-22.11 with a crash of the users service while its OpenFGA write is still in OpenFGA's hands.
late_fga_write.py keeps the lock after a time-out; a crash ends the lock (its DB session) and the
restarted process does not know a write is in flight. The next write finds OpenFGA 'already as asked'.
"""
from typing import NamedTuple

import sys
from pathlib import Path

# The shared explorer and the kept models are one folder up.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from explore import run


class S(NamedTuple):
    member: bool
    access: bool
    recorded: int
    seq: int
    outbox: frozenset
    inflight: tuple  # (v, allow) sent to OpenFGA, not yet landed
    lock: bool
    up: bool  # users service process
    started_wait: bool  # fixed: a restarted process has waited out OpenFGA's time limit
    revoke: str
    rv: int
    faults: int


INIT = S(True, False, 0, 1, frozenset({1}), (), False, True, True, "idle", 0, 1)


def make_steps(wait_on_start: bool):
    def process(s: S, v: int, allow: bool):
        if not s.up or s.lock or not s.started_wait:
            return
        if v <= s.recorded:
            yield "dropped", s, True
            return
        if s.access == allow:
            yield "already-as-asked", s._replace(recorded=v), True
            return
        yield "written", s._replace(access=allow, recorded=v), True
        if s.faults:
            # sent to OpenFGA under the lock, then the process crashes: lock (DB session) gone
            yield "sent-then-crashed", s._replace(faults=s.faults - 1, inflight=s.inflight + ((v, allow),),
                                                  up=False), False

    def steps(s: S):
        if not s.up:
            yield "restart", s._replace(up=True, started_wait=not wait_on_start)
        if s.up and not s.started_wait:  # time limit passes even with a write still in flight
            yield "waited-out-openfga-time-limit", s._replace(started_wait=True)
        for v in s.outbox:
            for o, t, ok in process(s, v, True):
                yield f"outbox-grant-v{v}-{o}", t._replace(outbox=t.outbox - {v}) if ok else t
        if s.revoke == "idle" and s.member:
            n = s.seq + 1
            yield f"revoke-note-v{n}", s._replace(seq=n, rv=n, revoke="noted")
        if s.revoke == "noted":
            for o, t, ok in process(s, s.rv, False):
                if ok:
                    yield f"revoke-call-{o}-commit", t._replace(member=False, revoke="done")
                else:
                    n = t.seq + 1
                    yield f"revoke-call-{o}-grant-again-v{n}", t._replace(seq=n, outbox=t.outbox | {n}, revoke="done")
        for i, (v, allow) in enumerate(s.inflight):
            rest = s.inflight[:i] + s.inflight[i + 1:]
            yield f"openfga-lands-late-v{v}", s._replace(access=allow, inflight=rest)
            yield f"openfga-cancels-v{v}", s._replace(inflight=rest)
    return steps


def never_more(s: S):
    return "OpenFGA allows a person the owning service says is revoked" if s.access and not s.member else None


def final(s: S):
    return "owner says granted, OpenFGA refuses" if s.member and not s.access else None


if __name__ == "__main__":
    run("Users service crashes with an OpenFGA write in flight (R-22.11)", [
        ("old wording: restarted process serves at once", False, (INIT, make_steps(False), never_more, final)),
        ("VARIANT write may land after the limit: restarted process waits out OpenFGA's request time limit before serving writes", True,
         (INIT, make_steps(True), never_more, final)),
    ])
