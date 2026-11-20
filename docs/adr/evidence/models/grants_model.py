"""Model of the permission write path in ADR 0022 (rules R-22.7 to R-22.11).

A service holds the truth about one relationship ("this person is in this project") in its own
database. The users service holds the copy in OpenFGA that answers checks. The two are changed
in two steps, not one transaction. The rules order the steps:

- a revoke is made in OpenFGA before the owning service's transaction (R-22.7);
- a grant is made straight after it, with the outbox as fallback (R-22.8);
- every write carries a version from a sequence that never hands out a number twice, and a grant
  takes its number only after it has locked the relationship's row (R-22.9);
- a revoke's transaction commits only if the row has not changed since the revoke began; and when
  the revoke's call fails or gives no answer, or its transaction is refused or fails, the owning
  service grants again by the ordinary path if the row still says granted (R-22.10). The model no
  longer finds a failure when that check is made without waiting for the row's lock, now that a
  revoke's note waits for it, so that variant is not in the list below;
- the users service compares the version and writes OpenFGA under one lock, records the
  version only after OpenFGA has been written, answers only after it has recorded, and never
  forgets the last version of a relationship (R-22.11);
- the transaction that notes a revoke holds the relationship's row against writers, reads the row's
  version and only then takes the revoke's number (R-22.10);
- the owning service notes a revoke in its own database before it makes it, and clears the note when
  the revoke has finished either way, so that after a crash it still knows there is a revoke to put
  right (R-22.10).

Explored, in every interleaving: two operations on the same relationship at once, in each
combination of grant and revoke, starting from granted and from not granted; the owning service's
transaction failing after a revoke; the owning service crashing before it can state the answer
again; the direct grant call being skipped by a crash; the outbox delivering a grant late; the
users service crashing part-way through a write; a write that took effect while its caller saw
a failure, through a timeout, an open breaker or a lost reply.

Checked: OpenFGA never allows what the owning service says is revoked (S-3), and a committed grant
always ends with access, even when the owning service crashes in the middle of putting a failed
revoke right. Each safeguard is then removed in turn, and the model must find the failure.
Run: python docs/adr/evidence/models/grants_model.py
"""
from collections.abc import Callable, Iterator
from typing import NamedTuple

from explore import run


class Worker(NamedTuple):
    kind: str  # grant or revoke
    phase: str  # new, locked, call, commit, restate, done
    version: int
    seen: int  # the row's version when the operation began


class State(NamedTuple):
    chosen: bool  # the starting state and the two operations have been picked
    workers: tuple[Worker, Worker]
    locked: bool  # a grant's transaction holds the relationship's row
    sequence: int  # last version handed out by the never-reused sequence
    row_version: int  # version of the relationship row in the owning service's database
    member: bool  # the owning service's answer
    access: bool  # OpenFGA's answer
    fga_version: int  # version of the last write the users service recorded
    in_flight: frozenset[int]  # grant versions still to be delivered from the outbox
    gap: bool  # the owning service crashed before putting a failed revoke right, and kept no note of it
    faults: int  # transaction failures and crashes left


NEW = Worker("", "new", 0, 0)
INITIAL = State(False, (NEW, NEW), False, 0, 0, False, False, 0, frozenset(), False, 2)


def set_worker(s: State, index: int, worker: Worker) -> State:
    return s._replace(workers=(worker, s.workers[1]) if index == 0 else (s.workers[0], worker))


def make_steps(version_check: bool = True, reuse_versions: bool = False, revoke_first: bool = True,
               commit_if_unchanged: bool = True, number_after_lock: bool = True,
               restate_after_failure: bool = True,
               write_before_recording: bool = True,
               restate_after_call_failure: bool = True,
               restate_under_lock: bool = True,
               answer_after_recording: bool = True,
               note_the_revoke: bool = True,
               keep_versions: bool = True,
               read_row_before_number: bool = True) -> Callable[[State], Iterator[tuple[str, State, bool]]]:
    def writes(s: State, version: int, allow: bool) -> Iterator[tuple[str, State, bool]]:
        """What the users service can do with one write, and whether the caller is told it worked."""
        if version_check and version <= s.fga_version:
            # An older or equal version changes nothing and is answered as done.
            yield "dropped", s, True
            return
        applied = s._replace(access=allow, fga_version=max(version, s.fga_version))
        yield "applied", applied, True
        if not s.faults:
            return
        # It took effect, and the caller saw a timeout, an open breaker or no reply.
        yield "applied-and-the-caller-sees-a-failure", applied._replace(faults=s.faults - 1), False
        if write_before_recording:
            # It wrote OpenFGA, then crashed before recording the version.
            written = s._replace(access=allow, faults=s.faults - 1)
            yield "written-then-crashed-before-recording", written, False
            if not answer_after_recording:
                yield "written-and-answered-then-crashed-before-recording", written, True
        else:
            # It recorded the version, then crashed before writing OpenFGA.
            yield "recorded-then-crashed", s._replace(fga_version=max(version, s.fga_version), faults=s.faults - 1), False

    def take(s: State) -> tuple[int, State]:
        if reuse_versions:
            return s.row_version + 1, s
        return s.sequence + 1, s._replace(sequence=s.sequence + 1)

    def steps(s: State) -> Iterator[tuple[str, State]]:
        if not s.chosen:
            for granted in (False, True):
                for first in ("grant", "revoke"):
                    for second in ("grant", "revoke"):
                        yield f"start-{'granted' if granted else 'empty'}-{first}-{second}", s._replace(
                            chosen=True, member=granted, access=granted, sequence=1 if granted else 0,
                            row_version=1 if granted else 0, fga_version=1 if granted else 0,
                            workers=(Worker(first, "new", 0, 0), Worker(second, "new", 0, 0)))
            return
        for index, worker in enumerate(s.workers):
            def move(state: State, phase: str, **changes: int) -> State:
                return set_worker(state, index, worker._replace(phase=phase, **changes))

            name = f"{worker.kind}-{index}"
            grant = worker.kind == "grant"
            if worker.phase == "new" and grant:
                if number_after_lock:
                    if not s.locked:
                        version, t = take(s)
                        yield f"{name}-lock-and-number", move(t._replace(locked=True), "locked", version=version)
                else:
                    version, t = take(s)
                    yield f"{name}-number", move(t, "numbered", version=version)
            if worker.phase == "numbered" and not s.locked:
                yield f"{name}-lock", move(s._replace(locked=True), "locked")
            if worker.phase == "locked":
                yield f"{name}-commit", move(s._replace(locked=False, member=True, row_version=s.row_version + 1,
                                                        in_flight=s.in_flight | {worker.version}), "call")
            if worker.phase == "new" and not grant:
                version, t = take(s)
                if revoke_first and read_row_before_number:
                    # The note's transaction holds the row against writers while it reads the row's
                    # version and then takes its number, so no grant can commit between the two.
                    if not s.locked:
                        yield f"{name}-begin", move(t, "call", version=version, seen=s.row_version)
                elif revoke_first:
                    yield f"{name}-take-number", move(t, "has-number", version=version)
                elif not s.locked:
                    yield f"{name}-commit", move(t._replace(member=False, row_version=s.row_version + 1), "call",
                                                 version=version)
            if worker.phase == "has-number":
                yield f"{name}-read-row-version", move(s, "call", seen=s.row_version)
            if worker.phase == "call":
                for outcome, t, told in writes(s, worker.version, grant):
                    if grant or not revoke_first:
                        # A grant that fails here is still in the outbox. Nothing else to do.
                        after_call = "done"
                    elif told:
                        after_call = "commit"
                    else:
                        # The request fails (R-22.7) and no transaction runs.
                        after_call = "restate" if restate_after_call_failure else "done"
                    yield f"{name}-call-{outcome}", move(t, after_call)
                if grant:
                    yield f"{name}-call-skipped", move(s, "done")
            if worker.phase == "commit" and not s.locked:
                failed = "restate" if restate_after_failure else "done"
                if commit_if_unchanged and s.row_version != worker.seen:
                    yield f"{name}-commit-refused", move(s, failed)
                else:
                    yield f"{name}-commit", move(s._replace(member=False, row_version=s.row_version + 1), "done")
                    if s.faults:
                        yield f"{name}-transaction-fails", move(s._replace(faults=s.faults - 1), failed)
            if worker.phase == "restate" and not (restate_under_lock and s.locked):
                # The revoke did not take effect in the database. If the row still says granted, grant it
                # again by the ordinary path, which locks the row and so turns away any revoke in flight.
                if s.member:
                    yield f"{name}-grant-again", set_worker(s, index, Worker("grant", "new", 0, 0))
                else:
                    yield f"{name}-nothing-to-put-right", move(s, "done")
                if s.faults and note_the_revoke:
                    # The note survives the crash, and the service puts the revoke right when it starts again.
                    yield f"{name}-crash-and-start-again", move(s._replace(faults=s.faults - 1), "restate")
                elif s.faults:
                    yield f"{name}-crash-before-putting-right", move(s._replace(gap=True, faults=s.faults - 1), "done")
        for version in s.in_flight:
            rest = s._replace(in_flight=s.in_flight - {version})
            for outcome, t, told in writes(rest, version, True):
                # A delivery that is not acknowledged is delivered again.
                yield f"outbox-grant-{version}-{outcome}", t if told else t._replace(in_flight=s.in_flight)
        if not keep_versions and s.fga_version and s.faults:
            # The users service prunes its record of versions while an old outbox row can still arrive.
            yield "permissions-service-forgets-its-versions", s._replace(fga_version=0, faults=s.faults - 1)
    return steps


def never_more_than_the_database(s: State) -> str | None:
    if s.chosen and s.access and not s.member:
        return "OpenFGA allows a person the owning service says is revoked"
    return None


def committed_grant_has_access(s: State) -> str | None:
    if s.member and not s.access:
        return "the owning service says granted, OpenFGA refuses, and nothing is left to deliver"
    return None


if __name__ == "__main__":
    args = (never_more_than_the_database, committed_grant_has_access)
    run("Grants and revokes between a service and OpenFGA (ADR 0022)", [
        ("design as decided: never more access than the owner says; a committed grant ends with access", True,
         (INITIAL, make_steps(), *args)),
        ("without refusing a revoke whose row changed since it began (R-22.10)", False,
         (INITIAL, make_steps(commit_if_unchanged=False), *args)),
        ("without granting again after a revoke's transaction fails or is refused (R-22.10)", False,
         (INITIAL, make_steps(restate_after_failure=False), *args)),
        ("without granting again after a revoke's call fails or gives no answer (R-22.10)", False,
         (INITIAL, make_steps(restate_after_call_failure=False), *args)),
        ("without a note of the revoke that survives a crash of the owning service (R-22.10)", False,
         (INITIAL, make_steps(note_the_revoke=False), *args)),
        ("with the users service forgetting versions while an old grant can still arrive (R-22.11)", False,
         (INITIAL, make_steps(keep_versions=False), *args)),
        ("with the users service answering before it records the version (R-22.11)", False,
         (INITIAL, make_steps(answer_after_recording=False), *args)),
        ("with a grant taking its number before it locks the row (R-22.9)", False,
         (INITIAL, make_steps(number_after_lock=False), *args)),
        ("with a revoke taking its number before it reads the row's version (R-22.10)", False,
         (INITIAL, make_steps(read_row_before_number=False), *args)),
        ("with versions taken from the row, so a failed revoke's number is used again (R-22.9)", False,
         (INITIAL, make_steps(reuse_versions=True), *args)),
        ("without the version on each write (R-22.9)", False,
         (INITIAL, make_steps(version_check=False), *args)),
        ("with the users service recording the version before it writes OpenFGA (R-22.11)", False,
         (INITIAL, make_steps(write_before_recording=False), *args)),
        ("with the revoke made after the database transaction instead of before (R-22.7)", False,
         (INITIAL, make_steps(revoke_first=False), *args)),
    ])
