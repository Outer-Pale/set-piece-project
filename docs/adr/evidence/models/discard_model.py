"""Variant of grants_model: a parked grant is discarded (R-22.8) while a revoke is under way (R-22.10).

R-22.8: on discard the users service asks the owning service what the relationship is now and
applies that "with the number of the relationship's last committed grant or revoke". R-22.9: a revoke
"takes its number in the transaction that commits its note", so a noted revoke's number is committed
in the owning database before the revoke has happened. Which number does the snapshot route return?

  A: the highest committed number, the noted revoke's included (a literal reading of R-22.8 + R-22.9)
  B: the number of the last grant or revoke whose data transaction committed (the note ignored)

Start: the owner says granted at number 2; OpenFGA holds granted at 1; grant 2's outbox copy is parked
and its direct call was lost. A revoke and the operator's discard then run in every interleaving.
"""
from typing import NamedTuple

from explore import run


class S(NamedTuple):
    member: bool  # owning service's row
    done_no: int  # number of the last grant/revoke whose data transaction committed
    note: int  # noted revoke's number, 0 if none
    seq: int
    access: bool  # OpenFGA
    fga_version: int  # users service's recorded version
    revoke: str  # new, noted, called, done
    discard: str  # parked, read, done
    snap: tuple  # (state, number) read by the discard


INITIAL = S(True, 2, 0, 2, True, 1, "new", "parked", ())


def write(s: S, number: int, allow: bool) -> S:
    if number <= s.fga_version:
        return s  # dropped, answered as done
    return s._replace(access=allow, fga_version=number)


def make_steps(count_the_note: bool):
    def steps(s: S):
        if s.revoke == "new":
            n = s.seq + 1
            yield "revoke-note", s._replace(seq=n, note=n, revoke="noted")
        if s.revoke == "noted":
            yield "revoke-call", write(s, s.note, False)._replace(revoke="called")
        if s.revoke == "called":
            yield "revoke-commit", s._replace(member=False, done_no=s.note, note=0, revoke="done")
        if s.discard == "parked":
            number = max(s.done_no, s.note) if count_the_note else s.done_no
            yield "discard-reads-snapshot", s._replace(discard="read", snap=(s.member, number))
        if s.discard == "read":
            state, number = s.snap
            yield f"discard-applies-{'granted' if state else 'revoked'}@{number}", write(s, number, state)._replace(
                discard="done")
    return steps


def never_more(s: S):
    return "OpenFGA allows a person the owning service says is revoked" if s.access and not s.member else None


def committed_grant(s: S):
    return "owner says granted, OpenFGA refuses" if s.member and not s.access else None


if __name__ == "__main__":
    run("Discard of a parked grant during a revoke (R-22.8 with R-22.9, R-22.10)", [
        ("B: snapshot gives the last finished grant or revoke's number", True,
         (INITIAL, make_steps(False), never_more, committed_grant)),
        ("A: snapshot gives the highest committed number, a noted revoke's included", False,
         (INITIAL, make_steps(True), never_more, committed_grant)),
    ])
