"""Variant: a compensation refused once by a transient fault, then sent again (R-09.10 with R-09.5).

R-09.5: a participant records each step it refused, so "a refused step that is sent again before the
point of no return" is refused. R-09.10: a refused compensation is refused and recorded like any command,
and the orchestrator sends it again a stated number of times. Here the fault clears after the first try.
"""
from typing import NamedTuple

from explore import run

RESENDS = 2


class S(NamedTuple):
    orch: str  # undoing, compensated, needs-person
    channel: frozenset
    effect: int
    refused_undo: bool  # participant's R-09.5 record
    fault: bool  # a transient fault is still present
    sent: int


INIT = S("undoing", frozenset({"undo#1"}), 1, False, True, 1)


def make_steps(record_blocks_resend: bool):
    def steps(s: S):
        for m in s.channel:
            t = s._replace(channel=s.channel - {m})
            if m.startswith("undo"):
                if record_blocks_resend and s.refused_undo:
                    yield f"deliver-{m}-refused-by-record", t._replace(channel=t.channel | {"refused"})
                elif s.fault:
                    yield f"deliver-{m}-refused-by-fault", t._replace(channel=t.channel | {"refused"},
                                                                    refused_undo=True, fault=False)
                else:
                    yield f"deliver-{m}-undone", t._replace(channel=t.channel | {"undone"}, effect=0)
            elif m == "refused" and s.orch == "undoing":
                if s.sent <= RESENDS:
                    yield "orch-resends-undo", t._replace(channel=t.channel | {f"undo#{s.sent + 1}"}, sent=s.sent + 1)
                else:
                    yield "orch-needs-person", t._replace(orch="needs-person")
            elif m == "undone" and s.orch == "undoing":
                yield "orch-compensated", t._replace(orch="compensated")
            else:
                yield f"ignore-{m}", t
    return steps


def final(s):
    if s.orch != "compensated" or s.effect != 0:
        return f"a fault that cleared after one try left the saga {s.orch}, step in force={s.effect}"
    return None


if __name__ == "__main__":
    run("Refused compensation sent again", [
        ("old wording: the refused-step record also covers a compensation", False,
         (INIT, make_steps(True), lambda s: None, final)),
        ("a compensation is not blocked by its own earlier refusal", True,
         (INIT, make_steps(False), lambda s: None, final)),
    ])
