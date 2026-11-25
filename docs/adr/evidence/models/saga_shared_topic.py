"""Variant: two participants read the orchestrator's one command topic (R-09.2, 0025 "Kinds of message").

Each participant reads every command on the topic in order. R-25.4 / R-09.10: a command whose type the
participant does not know is answered with a refusal. Replies carry the saga id as key; no rule says a
reply names the step it answers, so the orchestrator takes a refusal from the participant it is waiting on.
"""
from typing import NamedTuple

from explore import run


class S(NamedTuple):
    orch: str
    cmds: tuple  # ((kind, target), ...) on the orchestrator's topic
    off: tuple  # each participant's offset on that topic
    replies: frozenset  # (participant, kind, step)
    effect: tuple
    to_undo: frozenset
    undone: frozenset


INIT = S("new", (), (0, 0), frozenset(), (0, 0), frozenset(), frozenset())


def make_steps(skip_others: bool, match_step: bool):
    def steps(s: S):
        if s.orch == "new":
            yield "start", s._replace(orch="wait-1", cmds=(("do", 0),))
        for p in (0, 1):
            if s.off[p] < len(s.cmds):
                kind, target = s.cmds[s.off[p]]
                off = s.off[:p] + (s.off[p] + 1,) + s.off[p + 1:]
                t = s._replace(off=off)
                if target != p:
                    if not skip_others:  # unknown type: refused (R-25.4, R-09.10)
                        t = t._replace(replies=t.replies | {(p, "refused", target)})
                elif kind == "do":
                    t = t._replace(effect=t.effect[:p] + (1,) + t.effect[p + 1:],
                                   replies=t.replies | {(p, "ok", p)})
                else:
                    t = t._replace(effect=t.effect[:p] + (0,) + t.effect[p + 1:],
                                   replies=t.replies | {(p, "undone", p)})
                yield f"p{p}-reads-{kind}-{target}", t
        for r in s.replies:
            p, kind, step = r
            t = s._replace(replies=s.replies - {r})
            if s.orch == "wait-1" and r == (0, "ok", 0):
                t = t._replace(orch="wait-2", cmds=s.cmds + (("do", 1),))
            elif s.orch == "wait-2" and r == (1, "ok", 1):
                t = t._replace(orch="applied")
            elif s.orch == "wait-2" and p == 1 and kind == "refused" and (step == 1 or not match_step):
                t = t._replace(orch="undoing", to_undo=frozenset({0}), cmds=s.cmds + (("undo", 0),))
            elif s.orch == "undoing" and kind == "undone":
                u = s.undone | {p}
                t = t._replace(undone=u, orch="compensated" if u >= s.to_undo else "undoing")
            yield f"orch-takes-{p}-{kind}-{step}", t
    return steps


def inv(s):
    return None


def final(s):
    if s.orch == "applied" and s.effect != (1, 1):
        return f"applied but steps in force {s.effect}"
    if s.orch == "compensated" and s.effect != (0, 0):
        return f"compensated but steps in force {s.effect}"
    if s.orch not in ("applied", "compensated"):
        return f"stopped in {s.orch}"
    if s.orch == "compensated":
        return "compensated although both participants accept"
    return None


if __name__ == "__main__":
    run("Two participants on one command topic", [
        ("old wording: unknown command type refused, reply names no step", False, (INIT, make_steps(False, False), inv, final)),
        ("participant skips commands addressed to another", True, (INIT, make_steps(True, False), inv, final)),
        ("refused, but orchestrator matches reply to its step", True, (INIT, make_steps(False, True), inv, final)),
    ])
