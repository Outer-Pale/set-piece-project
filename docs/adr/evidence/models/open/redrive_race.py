"""R-07.5 + R-25.8: the operator marks a parked event; "the service's own consumer does the work" while the
same consumer keeps applying live events for the same thing (later ones flow past a parked one). The same
holds for the snapshot fetch after a discard. If newer-wins is a read of the held version followed by a
write, rather than one conditional write under the thing's lock, two handlers can interleave.
Start: held v1; v2 parked; live v3 arriving; operator redrives v2.
"""
from typing import NamedTuple
import sys
from pathlib import Path

# The shared explorer and the kept models are one folder up.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from explore import run


class H(NamedTuple):
    version: int
    phase: str  # new, read, done
    seen: int


class S(NamedTuple):
    held: int
    redrive: H
    live: H


INIT = S(1, H(2, "new", 0), H(3, "new", 0))


def make(atomic: bool):
    def steps(s: S):
        for name in ("redrive", "live"):
            h = getattr(s, name)
            if atomic and h.phase == "new":
                held = h.version if h.version > s.held else s.held
                yield f"{name}-v{h.version}-conditional-write", s._replace(held=held, **{name: h._replace(phase="done")})
            if not atomic and h.phase == "new":
                yield f"{name}-v{h.version}-reads-held", s._replace(**{name: h._replace(phase="read", seen=s.held)})
            if not atomic and h.phase == "read":
                held = h.version if h.version > h.seen else s.held
                yield f"{name}-v{h.version}-writes", s._replace(held=held, **{name: h._replace(phase="done")})
    return steps


def never_back(s: S):
    return None


def final(s: S):
    return None if s.held == 3 else f"thing went back to v{s.held} after v3 was applied"


if __name__ == "__main__":
    run("Redrive beside the live stream (R-07.5, R-25.8)", [
        ("compare and write as one conditional statement", True, (INIT, make(True), never_back, final)),
        ("read the held version, then write", False, (INIT, make(False), never_back, final)),
    ])
