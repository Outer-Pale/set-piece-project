"""Variant of late_fga_write: the in-flight write may land AFTER OpenFGA's time limit.

late_fga_write lets the read-back happen only once nothing is in flight, i.e. it assumes OpenFGA's
request time limit is a hard bound on when a write can land. With Postgres as OpenFGA's store, a COMMIT
the server has received completes even after the client's deadline (a cancel or a closed connection does
not undo it), so under a disk stall it can land later. Here the read-back may run while the write is
still in flight. Variant B re-sends the same write instead of reading back: a second insert or delete of
the same tuple waits on the in-flight row in Postgres, so its answer orders after it.
"""
from typing import NamedTuple

import sys
from pathlib import Path

# The shared explorer and the kept models are one folder up.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from explore import run
from late_fga_write import INIT, S, process, never_more, final


def make_steps(mode: str):
    def steps(s: S):
        for v in s.outbox:
            for o, t, ok in process(s, v, True, True):
                yield f"outbox-grant-v{v}-{o}", t._replace(outbox=t.outbox - {v}) if ok else t
        if s.revoke == "idle" and s.member:
            n = s.seq + 1
            yield f"revoke-note-v{n}", s._replace(seq=n, rv=n, revoke="noted")
        if s.revoke == "noted":
            for o, t, ok in process(s, s.rv, False, True):
                if ok:
                    yield f"revoke-call-{o}-then-commit", t._replace(member=False, revoke="done")
                else:
                    n = t.seq + 1
                    yield f"revoke-call-{o}-grant-again-v{n}", t._replace(seq=n, outbox=t.outbox | {n}, revoke="done")
        for i, (v, allow) in enumerate(s.inflight):
            rest = s.inflight[:i] + s.inflight[i + 1:]
            yield f"openfga-lands-late-v{v}", s._replace(access=allow, inflight=rest)
            yield f"openfga-cancels-v{v}", s._replace(inflight=rest)
        if s.blocked:
            v, allow = s.blocked
            if mode == "readback":
                # time limit passed; the write may still be in flight
                t = s._replace(blocked=())
                if s.access == allow and v > s.recorded:
                    t = t._replace(recorded=v)
                yield f"time-limit-passed-read-back-v{v}-release-lock", t
            elif not s.inflight or all(x != (v, allow) for x in s.inflight):
                # resend: answers only after the in-flight write on the same tuple has resolved
                yield f"resend-v{v}-answered-release-lock", s._replace(
                    blocked=(), access=allow, recorded=max(s.recorded, v))
    return steps


if __name__ == "__main__":
    run("OpenFGA write landing after its own time limit (R-22.11)", [
        ("read back once the time limit has passed (R-22.11 as written)", False,
         (INIT, make_steps("readback"), never_more, final)),
        ("re-send the same write until it answers", True, (INIT, make_steps("resend"), never_more, final)),
    ])
