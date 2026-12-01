import { writeRelationship, type WriteDeps } from "@outer-pale/chassis-authz/write";
import type { TxContext } from "@outer-pale/chassis-db";
import { ProblemException, problem } from "@outer-pale/chassis-http";
import type { RelationshipKey, StoredOp } from "./store.ts";

/** Kept back from the request's remaining time for its own reply (as the outbound client does). */
const MARGIN_MS = 50;

export interface ApplyDeps {
  /** Reads the stored `(version, op)` of a relationship (`readStored` over the service's database). */
  readonly readStored: (ctx: TxContext, key: RelationshipKey) => Promise<StoredOp | undefined>;
  /** The outbound client with its `openfga` target, the `authz` settings and the OpenFGA key. */
  readonly openfga: WriteDeps;
  readonly now?: () => number;
}

const unavailable = () =>
  new ProblemException(problem("authz-unavailable", 503, { detail: "the relationship could not be applied to OpenFGA", retryable: true }));

/**
 * Applies what the version store holds to OpenFGA, after the store's transaction has committed and with none open
 * (D-21; design-checkpoint 4.2, 4.5b). It reads the stored `(version, op)` and applies that op, not the request's, so a
 * late or repeated request converges on the newest state; a grant ignores a duplicate and a revoke a missing tuple.
 * A failure answers 503 with `retryable: true` (504 when the request's time is spent); the caller retries the same write,
 * which stores nothing new and applies again.
 */
export async function applyStored(deps: ApplyDeps, ctx: TxContext, key: RelationshipKey): Promise<void> {
  const stored = await deps.readStored(ctx, key);
  if (stored === undefined) throw new Error(`no stored version for ${key.object}#${key.relation}@${key.subject}`);
  const deadline = (ctx as Record<symbol, unknown>)[Symbol.for("chassis.deadline")];
  const remainingMs = typeof deadline === "number" ? { remainingMs: deadline - (deps.now ?? Date.now)() - MARGIN_MS } : {};
  try {
    await writeRelationship(deps.openfga, {
      op: stored.op,
      tuple: { user: key.subject, relation: key.relation, object: key.object },
      ...remainingMs,
    });
  } catch (e) {
    if (e instanceof ProblemException && (e.problem.status === 503 || e.problem.status === 504)) throw e;
    throw unavailable();
  }
}

let current: ApplyDeps | undefined;

/** Sets what the routes apply with (src/main.ts, once the settings and the OpenFGA key are loaded). */
export function useApply(deps: ApplyDeps): void {
  current = deps;
}

/** What the routes apply with. */
export function applyDeps(): ApplyDeps {
  if (current === undefined) throw new Error("the OpenFGA writer is not set: call useApply() before serving requests");
  return current;
}
