"""Variant: rebuild a read model from the snapshot route during live traffic, with publishing lag (R-11.4).

The owner commits versions 1..3 of one thing; Debezium publishes each some time after its commit. The
consumer notes the end of the topic, reads the snapshot (latest committed state), then reads the topic
from the noted end, newer wins. Variant: snapshot read before the end is noted.
"""
from typing import NamedTuple

from explore import run

LATEST = 3


class S(NamedTuple):
    committed: int
    published: int
    phase: str  # start, noted, snapped, done
    noted: int
    held: int
    pos: int


INIT = S(0, 0, "start", 0, 0, 0)


def make_steps(note_first: bool):
    def steps(s: S):
        if s.committed < LATEST:
            yield "commit", s._replace(committed=s.committed + 1)
        if s.published < s.committed:
            yield "publish", s._replace(published=s.published + 1)
        if note_first:
            if s.phase == "start":
                yield "note-end", s._replace(phase="noted", noted=s.published)
            if s.phase == "noted":
                yield "snapshot", s._replace(phase="snapped", held=max(s.held, s.committed), pos=s.noted)
        else:
            if s.phase == "start":
                yield "snapshot", s._replace(phase="snapped0", held=s.committed)
            if s.phase == "snapped0":
                yield "note-end", s._replace(phase="snapped", pos=s.published)
        if s.phase == "snapped" and s.pos < s.published:
            v = s.pos + 1  # topic holds versions 1..published in order
            yield f"consume-v{v}", s._replace(pos=s.pos + 1, held=max(s.held, v))
    return steps


def final(s):
    return None if s.held == LATEST else f"read model ended at v{s.held}, owner at v{LATEST}"


if __name__ == "__main__":
    run("Snapshot rebuild with publishing lag", [
        ("note the end, then ask (R-11.4)", True, (INIT, make_steps(True), lambda s: None, final)),
        ("ask, then note the end", False, (INIT, make_steps(False), lambda s: None, final)),
    ])
