"""Breadth-first search over every reachable state of a small model.

A model gives an initial state, a function from a state to its (label, next state) steps,
an invariant that must hold in every state, and a check that must hold in every final state
(a state with no steps left). All states must be hashable.
"""
from collections import deque


def explore(initial, steps, invariant, final_check, limit: int = 1_500_000):
    """Returns (problem, states_explored, trace). problem is None when every state passes."""
    parent = {initial: None}
    queue = deque([initial])
    while queue:
        state = queue.popleft()
        problem = invariant(state)
        successors = list(steps(state))
        if problem is None and not successors:
            problem = final_check(state)
        if problem is not None:
            return problem, len(parent), _trace(parent, state)
        for label, nxt in successors:
            if nxt not in parent:
                if len(parent) >= limit:
                    return f"state limit {limit} reached", len(parent), []
                parent[nxt] = (label, state)
                queue.append(nxt)
    return None, len(parent), []


def _trace(parent: dict, state: object) -> list[str]:
    labels = []
    while parent[state] is not None:
        label, state = parent[state]
        labels.append(label)
    return list(reversed(labels))


def run(name: str, variants: list) -> None:
    """variants: list of (description, expect_ok, explore-args). Exits non-zero on any surprise."""
    failed = False
    print(name)
    for description, expect_ok, args in variants:
        problem, count, trace = explore(*args)
        ok = problem is None
        verdict = "holds" if ok else f"VIOLATED: {problem}"
        surprise = ok != expect_ok
        failed = failed or surprise
        print(f"  {'UNEXPECTED ' if surprise else ''}{description}: {verdict} ({count} states)")
        if not ok:
            print(f"    shortest trace: {' > '.join(trace)}")
    if failed:
        raise SystemExit(1)
