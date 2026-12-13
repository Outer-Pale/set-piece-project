import { readRelationship, type WriteDeps } from "@outer-pale/chassis-authz/write";
import type { Db } from "@outer-pale/chassis-db";
import type { DB } from "./db-types.ts";

/** One relationship whose stored op and OpenFGA disagree. */
export interface Mismatch {
  readonly tenant: string;
  readonly object: string;
  readonly relation: string;
  readonly subject: string;
  /** What the version store says the relationship should be. */
  readonly stored: "grant" | "revoke";
  /** Whether OpenFGA holds the tuple. */
  readonly inOpenFga: boolean;
}

export interface ReconcileResult {
  readonly checked: number;
  readonly mismatches: readonly Mismatch[];
}

const PAGE = 500;

/**
 * The detection half of W-5 (skeleton review M13, M15; the AUTHZ-05 waiver): for every row of `relationship_version` in
 * each tenant, asks OpenFGA whether it holds exactly that tuple, and reports the rows where a stored grant is missing or a
 * stored revoke is still there. Read-only: it repairs nothing. Each page is read in its own short transaction and OpenFGA
 * is asked with none open (chassis ADR 0008 R1).
 */
export async function reconcile(db: Db<DB>, openfga: WriteDeps, tenants: readonly string[]): Promise<ReconcileResult> {
  let checked = 0;
  const mismatches: Mismatch[] = [];
  for (const tenant of tenants) {
    const ctx = { caller: { tenant, sub: "svc:permissions", client_id: "svc:permissions" } };
    let after: { object: string; relation: string; subject: string } | undefined;
    for (;;) {
      const cursor = after;
      const rows = await db.tx(ctx, (trx) => {
        let q = trx.selectFrom("relationship_version").select(["object", "relation", "subject", "op"]);
        if (cursor !== undefined) {
          q = q.where((eb) => eb(eb.refTuple("object", "relation", "subject"), ">", eb.tuple(cursor.object, cursor.relation, cursor.subject)));
        }
        return q.orderBy("object").orderBy("relation").orderBy("subject").limit(PAGE).execute();
      });
      for (const row of rows) {
        const inOpenFga = await readRelationship(openfga, { user: row.subject, relation: row.relation, object: row.object });
        const stored = row.op === "revoke" ? "revoke" : "grant";
        checked += 1;
        if (inOpenFga !== (stored === "grant")) {
          mismatches.push({ tenant, object: row.object, relation: row.relation, subject: row.subject, stored, inOpenFga });
        }
      }
      if (rows.length < PAGE) break;
      const last = rows[rows.length - 1]!;
      after = { object: last.object, relation: last.relation, subject: last.subject };
    }
  }
  return { checked, mismatches };
}
