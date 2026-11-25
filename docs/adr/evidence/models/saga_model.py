"""Model of an orchestrated saga in ADR 0009.

One orchestrator and two participants. The orchestrator sends "do" to the first, then to the second.
If the second refuses, or a deadline passes, it sends "undo" to whoever may have acted. Commands and
replies travel through the outbox and Kafka, so each can arrive late and one can arrive twice.

Explored, in every interleaving: the second participant accepting or refusing; a deadline passing
while a command is still in flight; a duplicate delivery of any one message.

Checked: the saga ends with both steps applied once, or with neither applied (S-8). The record a
participant keeps of each saga (R-09.5), its idempotence (R-09.4), and the rule that a command which
cannot be handled is answered with a refusal and never parked (R-09.10) are then removed in turn, and
the model must find the failure. Run: python docs/adr/evidence/models/saga_model.py

Not modelled: a crash of the orchestrator, a compensation that fails, a point of no return, and two
sagas on the same thing.
"""
from collections.abc import Callable, Iterator
from typing import NamedTuple

from explore import run


class State(NamedTuple):
    orchestrator: str  # new, wait-1, wait-2, undoing, applied or compensated
    channel: frozenset[str]  # messages in flight
    effect: tuple[int, int]  # how many times each participant's change is in force
    closed: tuple[bool, bool]  # the participant has recorded this saga as compensated
    undone: frozenset[int]  # participants that have confirmed the undo
    to_undo: frozenset[int]  # participants the orchestrator asked to undo
    second_refuses: bool
    deadlines: int
    duplicates: int
    parked: bool  # the second participant has set a command aside and reads nothing behind it


def initial(second_refuses: bool) -> State:
    return State("new", frozenset(), (0, 0), (False, False), frozenset(), frozenset(), second_refuses, 1, 1, False)


def set_at(pair: tuple, index: int, value: object) -> tuple:
    return (value, pair[1]) if index == 0 else (pair[0], value)


def make_steps(remember_saga: bool = True, idempotent: bool = True,
               refuse_what_cannot_be_handled: bool = True) -> Callable[[State], Iterator[tuple[str, State]]]:
    def compensate(s: State, participants: frozenset[int]) -> State:
        return s._replace(orchestrator="undoing", to_undo=participants,
                          channel=s.channel | {f"undo-{p}" for p in participants})

    def deliver(s: State, message: str) -> State:
        kind, _, who = message.partition("-")
        p = int(who)
        if kind == "do":
            if remember_saga and s.closed[p]:
                return s  # the saga was already compensated here: refuse
            if p == 1 and s.second_refuses:
                if refuse_what_cannot_be_handled:
                    return s._replace(channel=s.channel | {"refused-1"})
                return s._replace(parked=True)  # set aside like an event: no reply, and its key is held
            if idempotent and s.effect[p]:
                return s._replace(channel=s.channel | {f"ok-{p}"})
            return s._replace(effect=set_at(s.effect, p, s.effect[p] + 1), channel=s.channel | {f"ok-{p}"})
        if kind == "undo":
            return s._replace(effect=set_at(s.effect, p, 0), closed=set_at(s.closed, p, True),
                              channel=s.channel | {f"undone-{p}"})
        if kind == "ok" and p == 0 and s.orchestrator == "wait-1":
            return s._replace(orchestrator="wait-2", channel=s.channel | {"do-1"})
        if kind == "ok" and p == 1 and s.orchestrator == "wait-2":
            return s._replace(orchestrator="applied")
        if kind == "refused" and s.orchestrator == "wait-2":
            return compensate(s, frozenset({0}))
        if kind == "undone" and s.orchestrator == "undoing":
            undone = s.undone | {p}
            return s._replace(undone=undone, orchestrator="compensated" if undone >= s.to_undo else "undoing")
        return s  # a reply that no longer matters

    def steps(s: State) -> Iterator[tuple[str, State]]:
        if s.orchestrator == "new":
            yield "start", s._replace(orchestrator="wait-1", channel=s.channel | {"do-0"})
        if s.deadlines and s.orchestrator == "wait-1":
            yield "deadline-in-step-1", compensate(s, frozenset({0}))._replace(deadlines=s.deadlines - 1)
        if s.deadlines and s.orchestrator == "wait-2":
            yield "deadline-in-step-2", compensate(s, frozenset({0, 1}))._replace(deadlines=s.deadlines - 1)
        for message in s.channel:
            if s.parked and message in ("do-1", "undo-1"):
                continue  # held behind the parked command, which shares the saga's key
            yield f"deliver-{message}", deliver(s._replace(channel=s.channel - {message}), message)
            if s.duplicates:
                yield f"deliver-{message}-twice", deliver(s, message)._replace(duplicates=s.duplicates - 1)
    return steps


def at_most_once(s: State) -> str | None:
    if max(s.effect) > 1:
        return f"a step was applied {max(s.effect)} times"
    return None


def all_or_nothing(s: State) -> str | None:
    if s.orchestrator == "applied" and s.effect != (1, 1):
        return f"the saga reports applied, but the steps in force are {s.effect}"
    if s.orchestrator == "compensated" and s.effect != (0, 0):
        return f"the saga reports compensated, but the steps in force are {s.effect}"
    if s.orchestrator not in ("applied", "compensated"):
        return f"the saga stopped in state {s.orchestrator}"
    return None


if __name__ == "__main__":
    variants = []
    for refuses in (False, True):
        label = "second step refuses" if refuses else "second step accepts"
        variants += [
            (f"design as decided, {label}: all applied or all compensated", True,
             (initial(refuses), make_steps(), at_most_once, all_or_nothing)),
            (f"without the participant's record of the saga (R-09.5), {label}", False,
             (initial(refuses), make_steps(remember_saga=False), at_most_once, all_or_nothing)),
        ]
    variants.append(("without idempotent steps (R-09.4), second step accepts", False,
                     (initial(False), make_steps(idempotent=False), at_most_once, all_or_nothing)))
    variants.append(("with a command that cannot be handled parked like an event, not refused (R-09.10)", False,
                     (initial(True), make_steps(refuse_what_cannot_be_handled=False), at_most_once, all_or_nothing)))
    run("Orchestrated saga with two participants (ADR 0009)", variants)
