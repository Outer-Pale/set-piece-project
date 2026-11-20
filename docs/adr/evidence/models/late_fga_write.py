"""Variant of grants_model: an OpenFGA write that lands AFTER the users service timed out on it.

grants_model treats a write whose caller saw a failure as already applied at that moment. Here a write
the users service sent can still be in OpenFGA's hands (its handler waiting on Postgres) after the
users service has given up, released its lock (R-22.11) and served the next write for the same
relationship. OpenFGA has no compare-and-set, so the late write can land on top of a newer one.

Owner: grant v1 committed, then a revoke (v2, noted, called before its transaction, R-22.7/R-22.10,
grant again on failure). Users service: one lock, compare version, write OpenFGA, record after
writing, answer after recording; a write that finds OpenFGA already as asked is recorded (R-22.11).
"""
from typing import NamedTuple

from explore import run


class S(NamedTuple):
    member: bool
    access: bool
    recorded: int
    seq: int
    outbox: frozenset  # grant versions still to deliver
    inflight: tuple  # (version, allow) sent to OpenFGA, not yet landed
    blocked: tuple  # fixed variant: the write whose outcome is unknown, lock still held
    revoke: str  # idle, noted, done
    rv: int
    faults: int


INIT = S(True, False, 0, 1, frozenset({1}), (), (), "idle", 0, 1)


def process(s: S, v: int, allow: bool, fixed: bool):
    """Yield (outcome, state, told_ok) for the users service handling one write under its lock."""
    if s.blocked:
        return
    if v <= s.recorded:
        yield "dropped", s, True
        return
    if s.access == allow:
        yield "already-as-asked", s._replace(recorded=v), True
        return
    yield "written", s._replace(access=allow, recorded=v), True
    if s.faults:
        t = s._replace(faults=s.faults - 1, inflight=s.inflight + ((v, allow),))
        if fixed:
            yield "timed-out-lock-kept", t._replace(blocked=(v, allow)), False
        else:
            yield "timed-out-lock-released", t, False


def make_steps(fixed: bool):
    def steps(s: S):
        for v in s.outbox:
            for o, t, ok in process(s, v, True, fixed):
                yield f"outbox-grant-v{v}-{o}", t._replace(outbox=t.outbox - {v}) if ok else t
        if s.revoke == "idle" and s.member:
            n = s.seq + 1
            yield f"revoke-note-v{n}", s._replace(seq=n, rv=n, revoke="noted")
        if s.revoke == "noted":
            for o, t, ok in process(s, s.rv, False, fixed):
                if ok:
                    yield f"revoke-call-{o}-then-commit", t._replace(member=False, revoke="done")
                else:
                    n = t.seq + 1  # R-22.10: row still says granted, so grant again by the ordinary path
                    yield f"revoke-call-{o}-grant-again-v{n}", t._replace(seq=n, outbox=t.outbox | {n}, revoke="done")
        for i, (v, allow) in enumerate(s.inflight):
            rest = s.inflight[:i] + s.inflight[i + 1:]
            landed = s._replace(access=allow, inflight=rest)
            yield f"openfga-lands-late-v{v}-{'grant' if allow else 'revoke'}", landed
            yield f"openfga-cancels-v{v}", s._replace(inflight=rest)
        if fixed and s.blocked and not s.inflight:
            v, allow = s.blocked
            t = s._replace(blocked=())
            if s.access == allow and v > s.recorded:
                t = t._replace(recorded=v)
            yield f"read-back-v{v}-release-lock", t
    return steps


def never_more(s: S):
    return "OpenFGA allows a person the owning service says is revoked" if s.access and not s.member else None


def final(s: S):
    return "owner says granted, OpenFGA refuses, nothing left to deliver" if s.member and not s.access else None


if __name__ == "__main__":
    run("OpenFGA write landing after the users service timed out", [
        ("old wording: the lock is released on a time-out", False, (INIT, make_steps(False), never_more, final)),
        ("lock kept until the unknown write is resolved, then read back", True, (INIT, make_steps(True), never_more, final)),
    ])
