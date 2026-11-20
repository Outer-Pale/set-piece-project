"""R-25.5: a consumer of state moves from schema topic v1 to v2. The publisher writes every change to both
(two outbox rows, same number, R-25.6); Debezium publishes each topic's row at its own pace.
The consumer "first reads the old topic to its end", then reads the new topic. From where?
  latest : the new topic's end at the moment it switches (Kafka's default for a new group, auto.offset.reset=latest)
  noted  : a position on the new topic noted BEFORE it reads the old one to its end
  earliest: the new topic's earliest record
"""
from typing import NamedTuple
import sys
from pathlib import Path

# The shared explorer and the kept models are one folder up.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from explore import run

LATEST = 3


class S(NamedTuple):
    committed: int
    pub1: int
    pub2: int
    phase: str  # old, switched
    pos1: int
    pos2: int
    noted2: int
    held: int


INIT = S(0, 0, 0, "old", 0, 0, -1, 0)


def make(start: str):
    def steps(s: S):
        if s.committed < LATEST:
            yield "commit", s._replace(committed=s.committed + 1)
        if s.pub1 < s.committed:
            yield "publish-v1", s._replace(pub1=s.pub1 + 1)
        if s.pub2 < s.committed:
            yield "publish-v2", s._replace(pub2=s.pub2 + 1)
        if s.phase == "old":
            if start == "noted" and s.noted2 < 0:
                yield "note-new-topic-end", s._replace(noted2=s.pub2)
            if s.pos1 < s.pub1:
                yield f"read-v1-{s.pos1 + 1}", s._replace(pos1=s.pos1 + 1, held=max(s.held, s.pos1 + 1))
            if s.pos1 == s.pub1 and (start != "noted" or s.noted2 >= 0):
                p2 = {"latest": s.pub2, "noted": s.noted2, "earliest": 0}[start]
                yield "old-topic-at-end-switch", s._replace(phase="switched", pos2=p2)
        if s.phase == "switched" and s.pos2 < s.pub2:
            yield f"read-v2-{s.pos2 + 1}", s._replace(pos2=s.pos2 + 1, held=max(s.held, s.pos2 + 1))
    return steps


def final(s: S):
    return None if s.held == LATEST else f"consumer holds v{s.held}, owner at v{LATEST}"


if __name__ == "__main__":
    run("Consumer moving from schema topic v1 to v2 (R-25.5)", [
        ("new topic read from its earliest record (or a rebuild)", True, (INIT, make("earliest"), lambda s: None, final)),
        ("new topic read from a position noted before draining the old one", False, (INIT, make("noted"), lambda s: None, final)),
        ("new topic read from its end at the switch", False, (INIT, make("latest"), lambda s: None, final)),
    ])
