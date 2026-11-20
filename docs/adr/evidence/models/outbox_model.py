"""Model of the event path in ADRs 0007, 0010, 0011 and 0025.

  service commit -> outbox row -> Debezium (log tailing) -> one Kafka partition -> consumer

Two things share one partition, so a consumer that stops on one message stops everything.

Faults explored, in every interleaving: Debezium restarts after sending an event and before
recording its position, so it sends the event again; the replication slot is lost and the outbox
table is re-read in commit order; the consumer crashes after its database commit and before its offset
commit, so it receives the event again; one event cannot be handled until a person redrives it; the
topic is compacted; the broker loses records it had acknowledged but not flushed.

Checked for state events (R-25.8, newer wins): each thing ends at its latest version and never goes
backwards. Checked for a sequential consumer: every version is applied once, in order. Each
safeguard is then removed in turn, and the model must find the failure.
Run: python docs/adr/evidence/models/outbox_model.py

Compaction keeps the last record for each thing, as Kafka does, whatever its version.

Only the event that failed is parked (R-07.5, S-7). Later events for the same thing are applied, and
the version check is what makes the parked one harmless when it is redriven: with the check taken
away, the model finds a redriven older event overwriting a newer one, even with the re-read in
commit order. A discard is modelled for the state-event consumer: the parked event is dropped and
the thing is fetched from its owner.

Not modelled: more than one partition, more than one consumer group, a rebuild during live traffic
(see snapshot_rebuild.py), and a discard in a sequential consumer.
"""
from collections.abc import Callable, Iterator
from typing import NamedTuple

from explore import run

# (thing, version) in commit order. An event's id is its index.
EVENTS = [(0, 1), (1, 1), (0, 2), (1, 2), (0, 3)]
THINGS = 2
LATEST = (3, 2)
POISON = 2  # thing 0, version 2


class State(NamedTuple):
    committed: int  # outbox rows committed by the service
    published: int  # rows Debezium has sent and recorded
    snapshot: frozenset[int]  # rows still to send from a re-read of the outbox table
    log: tuple[int, ...]  # the Kafka partition
    offset: int  # the consumer's committed offset
    seen: frozenset[int]  # the inbox: every event id received, whatever happened to it
    last: tuple[int, ...]  # last version applied, per thing
    parked: tuple[tuple[int, ...], ...]  # events set aside behind a failure, per thing
    waiting: tuple[frozenset[int], ...]  # events held behind a version gap, per thing
    applied: tuple[tuple[int, ...], ...]  # versions applied, per thing, in the order applied
    fixed: bool  # the poison event's fault has been corrected
    faults: tuple[int, int, int, int]  # connector restarts, consumer restarts, slot losses, tail losses left


def initial(faults: tuple[int, int, int, int] = (1, 1, 1, 1)) -> State:
    empty: tuple[tuple[int, ...], ...] = tuple(() for _ in range(THINGS))
    nothing = tuple(frozenset[int]() for _ in range(THINGS))
    return State(0, 0, frozenset(), (), 0, frozenset(), (0,) * THINGS, empty, nothing, empty, False, faults)


def replace_at(items: tuple, index: int, value: object) -> tuple:
    return items[:index] + (value,) + items[index + 1:]


def use_fault(faults: tuple[int, int, int, int], index: int) -> tuple[int, int, int, int]:
    return replace_at(faults, index, faults[index] - 1)


def receive(state: State, event: int, gate: str, inbox: bool, redriving: bool = False, poison: int = POISON) -> State:
    """The consumer's one database transaction for one received event.

    Only the event that failed is parked (R-07.5). Later events for the same thing go on: the version
    check drops a redriven older one, and a sequential consumer holds them at the gap.
    """
    thing, version = EVENTS[event]
    if inbox and event in state.seen and not redriving:
        return state
    state = state._replace(seen=state.seen | {event})
    if gate != "none" and version <= state.last[thing]:
        return state
    if gate == "sequential" and version > state.last[thing] + 1:
        return state._replace(waiting=replace_at(state.waiting, thing, state.waiting[thing] | {event}))
    if event == poison and not state.fixed:
        return state._replace(parked=replace_at(state.parked, thing, state.parked[thing] + (event,)))
    state = state._replace(last=replace_at(state.last, thing, version),
                           applied=replace_at(state.applied, thing, state.applied[thing] + (version,)))
    # Anything that was waiting for this version can now go.
    for held in sorted(state.waiting[thing], key=lambda e: EVENTS[e][1]):
        if held in state.waiting[thing] and EVENTS[held][1] == state.last[thing] + 1:
            state = state._replace(waiting=replace_at(state.waiting, thing, state.waiting[thing] - {held}))
            state = receive(state, held, gate, inbox, redriving=True, poison=poison)
    return state


def compact(log: tuple[int, ...], offset: int) -> tuple[int, ...]:
    """Keep only the last unread record for each thing. Kafka compacts by position, not by version."""
    unread = log[offset:]
    kept = tuple(e for i, e in enumerate(unread)
                 if not any(EVENTS[later][0] == EVENTS[e][0] for later in unread[i + 1:]))
    return log[:offset] + kept


def make_steps(gate: str = "newer", inbox: bool = True, retain_outbox: bool = True, parking: bool = True,
               redrive: bool = True, compacted: bool = False, flush_each_record: bool = True,
               ordered_reread: bool = True, poison: int = POISON, discard: bool = False,
               fetch_on_discard: bool = True) -> Callable[[State], Iterator[tuple[str, State]]]:
    def steps(s: State) -> Iterator[tuple[str, State]]:
        connector_restarts, consumer_restarts, slot_losses, tail_losses = s.faults
        if s.committed < len(EVENTS):
            yield "commit", s._replace(committed=s.committed + 1)
        if not s.snapshot and s.published < s.committed:
            yield "publish", s._replace(log=s.log + (s.published,), published=s.published + 1)
            if connector_restarts:
                yield "publish-then-connector-restart", s._replace(log=s.log + (s.published,),
                                                                   faults=use_fault(s.faults, 0))
        if slot_losses and s.committed and not s.snapshot:
            rows = frozenset(range(s.committed)) if retain_outbox else frozenset[int]()
            yield "slot-lost", s._replace(snapshot=rows, published=s.committed, faults=use_fault(s.faults, 2))
        for event in ({min(s.snapshot)} if ordered_reread and s.snapshot else s.snapshot):
            yield f"snapshot-row-{event}", s._replace(log=s.log + (event,), snapshot=s.snapshot - {event})
        if compacted and compact(s.log, s.offset) != s.log:
            yield "compact", s._replace(log=compact(s.log, s.offset))
        if not flush_each_record and tail_losses and len(s.log) > s.offset:
            yield "broker-loses-unflushed-tail", s._replace(log=s.log[:-1], faults=use_fault(s.faults, 3))
        if s.offset < len(s.log):
            event = s.log[s.offset]
            blocked = not parking and event == poison and not s.fixed and event not in s.seen
            if not blocked:
                after = receive(s, event, gate, inbox, poison=poison)
                yield f"consume-{event}", after._replace(offset=s.offset + 1)
                if consumer_restarts:
                    yield f"consume-{event}-then-consumer-restart", after._replace(faults=use_fault(s.faults, 1))
        for thing in range(THINGS):
            if redrive and s.parked[thing]:
                after = s._replace(fixed=True, parked=replace_at(s.parked, thing, ()))
                for event in s.parked[thing]:
                    after = receive(after, event, gate, inbox, redriving=True, poison=poison)
                yield f"redrive-{thing}", after
            if discard and s.parked[thing]:
                # The parked event is dropped, and the consumer fetches the thing from its owner's
                # snapshot route (R-07.5, R-11.4): the latest version the owner has committed.
                after = s._replace(parked=replace_at(s.parked, thing, ()))
                current = max((v for t, v in EVENTS[:s.committed] if t == thing), default=0)
                if fetch_on_discard and current > after.last[thing]:
                    after = after._replace(last=replace_at(after.last, thing, current),
                                           applied=replace_at(after.applied, thing, after.applied[thing] + (current,)))
                yield f"discard-{thing}", after
    return steps


def never_backwards(s: State) -> str | None:
    for thing in range(THINGS):
        if list(s.applied[thing]) != sorted(set(s.applied[thing])):
            return f"thing {thing} applied versions {s.applied[thing]}"
    return None


def ends_at_latest(s: State) -> str | None:
    for thing in range(THINGS):
        if s.last[thing] != LATEST[thing]:
            return f"thing {thing} ended at version {s.last[thing]}, not {LATEST[thing]}"
    return None


def every_version_applied(s: State) -> str | None:
    for thing in range(THINGS):
        if s.applied[thing] != tuple(range(1, LATEST[thing] + 1)):
            return f"thing {thing} ended with versions {s.applied[thing]} applied"
    return None


def poison_isolated(s: State) -> str | None:
    """Only the healthy thing is checked. Where the parked thing stops depends on arrival order."""
    if s.last[1] != LATEST[1]:
        return f"the healthy thing ended at version {s.last[1]}, not {LATEST[1]}"
    return None


if __name__ == "__main__":
    run("Outbox, Debezium, Kafka and consumer (ADRs 0007, 0010, 0011 and 0025)", [
        ("state events as decided (newer wins): each thing ends at its latest version", True,
         (initial(), make_steps(), never_backwards, ends_at_latest)),
        ("state events on a compacted topic (slot loss and compaction only, to bound the search)", True,
         (initial((0, 0, 1, 0)), make_steps(compacted=True), never_backwards, ends_at_latest)),
        ("a sequential consumer on a kept, uncompacted topic: every version once, in order", True,
         (initial(), make_steps(gate="sequential"), never_backwards, every_version_applied)),
        ("never redriven: the parked event holds nothing, and each thing still ends at its latest version", True,
         (initial(), make_steps(redrive=False), never_backwards, ends_at_latest)),
        ("the latest event of a thing parked and then discarded: the snapshot fetch brings the thing up to date", True,
         (initial(), make_steps(redrive=False, poison=4, discard=True), never_backwards, ends_at_latest)),
        ("the same, with no fetch after the discard (R-07.5)", False,
         (initial(), make_steps(redrive=False, poison=4, discard=True, fetch_on_discard=False), never_backwards,
          ends_at_latest)),
        ("state events on a compacted topic, with the outbox re-read in no particular order (R-10.4)", False,
         (initial((0, 0, 1, 0)), make_steps(compacted=True, ordered_reread=False), never_backwards, ends_at_latest)),
        ("a sequential consumer on a compacted topic (ruled out by R-25.9)", False,
         (initial((0, 0, 1, 0)), make_steps(gate="sequential", compacted=True), never_backwards,
          every_version_applied)),
        ("with no version check, inbox only, and the outbox re-read in commit order: a redriven older event wins", False,
         (initial(), make_steps(gate="none"), never_backwards, ends_at_latest)),
        ("with no version check, inbox only, and the outbox re-read in no particular order", False,
         (initial(), make_steps(gate="none", ordered_reread=False), never_backwards, ends_at_latest)),
        ("without keeping published outbox rows (R-10.4)", False,
         (initial(), make_steps(retain_outbox=False), never_backwards, ends_at_latest)),
        ("without parking, never redriven (R-07.5): one poison event stops the partition", False,
         (initial(), make_steps(parking=False, redrive=False), never_backwards, poison_isolated)),
        ("without flushing each record on the single broker (R-07.10)", False,
         (initial(), make_steps(flush_each_record=False), never_backwards, ends_at_latest)),
    ])
