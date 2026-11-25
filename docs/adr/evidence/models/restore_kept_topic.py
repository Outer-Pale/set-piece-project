"""Undo by restore (R-28.11) against a topic kept for good and a consumer of history (R-07.7, R-17.8, R-25.9).

One writer commits audit records 0..N-1 through its outbox. Its topic is declared kept for good.
The outbox prunes a published row once it is older than RET commits (R-10.4: pruning looks only at the
replication slot, never at consumers). The consumer of history (the audit store) may be away for a
while (R-07.5: it waits however long; or R-28.6: it was left out of a confirmed release).
An undo restores the Postgres server (outbox and the consumer's own database), discards Kafka,
and has every outbox read again (R-28.11). Checked at the end: the consumer holds every committed record.
"""
from typing import NamedTuple

from explore import run

N, RET = 4, 1


class S(NamedTuple):
    committed: int
    outbox: frozenset
    queue: tuple       # rows Debezium still has to send (live tail or re-read)
    kafka: tuple       # the topic, kept for good
    offset: int
    seen: frozenset    # the audit store's kept records (its inbox)
    up: bool
    away_left: int
    undo_left: int


INIT = S(0, frozenset(), (), (), 0, frozenset(), True, 1, 1)


def make_steps(prune_kept: bool, undo: bool):
    def steps(s: S):
        if s.committed < N:
            r = s.committed
            yield f"commit-{r}", s._replace(committed=r + 1, outbox=s.outbox | {r}, queue=s.queue + (r,))
        if s.queue:
            r = s.queue[0]
            yield f"publish-{r}", s._replace(queue=s.queue[1:], kafka=s.kafka + (r,))
        published = set(s.kafka)
        for r in sorted(s.outbox):
            if prune_kept and r in published and s.committed - r > RET:
                yield f"prune-{r}", s._replace(outbox=s.outbox - {r})
            break
        if s.up and s.away_left:
            yield "audit-store-away", s._replace(up=False, away_left=0)
        if not s.up:
            yield "audit-store-back", s._replace(up=True)
        if s.up and s.offset < len(s.kafka):
            r = s.kafka[s.offset]
            yield f"consume-{r}", s._replace(offset=s.offset + 1, seen=s.seen | {r})
        if undo and s.undo_left and not s.queue:
            # backup taken with services stopped, release found bad, restore before confirmation:
            # databases as they were, Kafka empty, every outbox read again in commit order
            yield "apply-then-undo", s._replace(kafka=(), offset=0, queue=tuple(sorted(s.outbox)), undo_left=0)
    return steps


def final(s: S):
    missing = set(range(N)) - s.seen
    return f"audit records {sorted(missing)} committed but never reach the trail" if missing else None


if __name__ == "__main__":
    run("Undo by restore against a topic kept for good", [
        ("no undo: Kafka keeps the topic for good", True, (INIT, make_steps(True, False), lambda s: None, final)),
        ("R-28.11 as written: Kafka discarded, outbox pruned by R-10.4", False,
         (INIT, make_steps(True, True), lambda s: None, final)),
        ("fix: rows routed to a kept-for-good topic are never pruned", True,
         (INIT, make_steps(False, True), lambda s: None, final)),
    ])
