import { createHash } from "node:crypto";
import type { Db, TxContext } from "@outer-pale/chassis-db";
import type { EventsTrx } from "@outer-pale/chassis-events";
import { sql, type ExpressionBuilder, type Kysely } from "kysely";
import type { DB } from "./db-types.ts";
import { relationships } from "./db.ts";
import { relationshipGranted, relationshipRevoked } from "./events/relationship.ts";

/** One relationship: the OpenFGA tuple without its operation. */
export interface RelationshipKey {
  readonly object: string;
  readonly relation: string;
  /** The tuple's user, for example `user:<id>`. */
  readonly subject: string;
}

/** What the version store holds for a relationship: the last version applied and whether it was a grant or a revoke. */
export interface StoredOp {
  readonly version: number;
  readonly op: "grant" | "revoke";
}

export type RelationshipWrite = RelationshipKey & StoredOp;

/**
 * The namespace of the relationship aggregate's ids (UUID v5 of `object|relation|subject`). Permanent: changing it would
 * give every existing relationship a second aggregate.
 */
export const RELATIONSHIP_NAMESPACE = "0b6f2f0e-6c1d-4b8e-9a51-3c7e5d2a9f40";

/** UUID v5 (RFC 9562 5.5) of `object|relation|subject` in {@link RELATIONSHIP_NAMESPACE}. */
export function relationshipId(key: RelationshipKey): string {
  const hash = createHash("sha1")
    .update(Buffer.from(RELATIONSHIP_NAMESPACE.replaceAll("-", ""), "hex"))
    .update(`${key.object}|${key.relation}|${key.subject}`, "utf8")
    .digest();
  const b = hash.subarray(0, 16);
  b[6] = (b[6]! & 0x0f) | 0x50;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** A revoke is pending only when it takes away access the subject has: a stored grant, or an earlier revoke still pending. */
const revokePending = sql<boolean>`excluded.op = 'revoke' and (relationship_version.op = 'grant' or relationship_version.revoke_pending)`;

/**
 * The version-guarded upsert (D-21; design-checkpoint 4.5b step 2): it writes the row only when there is none, the
 * stored version is older, or a grant meets a stored revoke at the same version (A-2), and returns the version only
 * when it wrote. The tenant comes from the transaction's
 * `chassis.tenant_id`, so row-level security applies.
 */
export function versionUpsert(qb: Kysely<DB>, w: RelationshipWrite) {
  return qb
    .insertInto("relationship_version")
    .values({
      tenant_id: sql<string>`current_setting('chassis.tenant_id')`,
      object: w.object,
      relation: w.relation,
      subject: w.subject,
      version: w.version,
      op: w.op,
    })
    .onConflict((oc) =>
      oc
        .columns(["tenant_id", "object", "relation", "subject"])
        .doUpdateSet({ version: (eb) => eb.ref("excluded.version"), op: (eb) => eb.ref("excluded.op"), revoke_pending: revokePending })
        // Newer wins; at an equal version a grant replaces a revoke (A-2 tie rule, Harry 12 Dec 2026): a revoke stored
        // at n+1 whose change then failed must not drop the next grant, which also arrives at n+1.
        .where((eb) =>
          eb.or([
            eb("relationship_version.version", "<", eb.ref("excluded.version")),
            eb.and([
              eb("relationship_version.version", "=", eb.ref("excluded.version")),
              eb("relationship_version.op", "=", "revoke"),
              eb(eb.ref("excluded.op"), "=", "grant"),
            ]),
          ]),
        ),
    )
    .returning(["version"]);
}

const isUniqueViolation = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === "23505";

async function storeOnce(db: Db<DB>, ctx: TxContext, w: RelationshipWrite): Promise<{ changed: boolean }> {
  return db.tx(ctx, async (plain) => {
    // createDb does not carry the extension's types, so the handle is cast to the one that has `publish`.
    const trx = plain as EventsTrx<DB>;
    const written = await versionUpsert(trx, w).executeTakeFirst();
    // Not newer than what is stored: nothing changes and nothing is published.
    if (written === undefined) return { changed: false };
    const id = relationshipId(w);
    const existing = await trx.selectFrom("relationships").select("version").where("id", "=", id).executeTakeFirst();
    const result =
      existing === undefined
        ? await trx.create(relationships, { id, object: w.object, relation: w.relation, subject: w.subject })
        : await trx.change(relationships, id, Number(existing.version), () => ({}));
    const type = w.op === "grant" ? relationshipGranted.type : relationshipRevoked.type;
    await trx.publish(result, type, { object: w.object, relation: w.relation, subject: w.subject, version: w.version });
    return { changed: true };
  });
}

/**
 * Stores a grant or a revoke in one transaction (D-21; design-checkpoint 4.5b steps 2 to 4, without the lock, which is
 * AUTHZ-05): the version-guarded upsert on `relationship_version`, then, only when it changed a row, a change of the
 * relationship aggregate with one `permissions.relationship.granted.v1` or `.revoked.v1` event carrying the actor of `ctx`.
 * An older version changes nothing, nor does an equal one, except that a grant replaces a revoke at the same version. It never calls OpenFGA: {@link applyStored} does that after commit.
 * Two first writes of one relationship can race on the aggregate's insert; the loser retries the whole transaction once.
 */
export async function storeRelationship(db: Db<DB>, ctx: TxContext, w: RelationshipWrite): Promise<{ changed: boolean }> {
  try {
    return await storeOnce(db, ctx, w);
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    return storeOnce(db, ctx, w);
  }
}

/** Reads the stored `(version, op)` of a relationship in the caller's tenant, in its own short transaction. */
export async function readStored(db: Db<DB>, ctx: TxContext, key: RelationshipKey): Promise<StoredOp | undefined> {
  const row = await db.tx(ctx, (trx) =>
    trx
      .selectFrom("relationship_version")
      .select(["version", "op"])
      .where("object", "=", key.object)
      .where("relation", "=", key.relation)
      .where("subject", "=", key.subject)
      .executeTakeFirst(),
  );
  if (row === undefined) return undefined;
  return { version: Number(row.version), op: row.op === "revoke" ? "revoke" : "grant" };
}

/**
 * Records that OpenFGA has applied `applied`, what `applyStored` returned: any request can be the one that applies a stored
 * revoke, a late grant included. A grant needs no record, and a newer stored op is left as it is.
 */
export async function settleRevoke(db: Db<DB>, ctx: TxContext, key: RelationshipKey, applied: StoredOp): Promise<void> {
  if (applied.op !== "revoke") return;
  await db.tx(ctx, (trx) =>
    trx
      .updateTable("relationship_version")
      .set({ revoke_pending: false })
      .where("object", "=", key.object)
      .where("relation", "=", key.relation)
      .where("subject", "=", key.subject)
      .where("version", "=", String(applied.version))
      .where("revoke_pending", "=", true)
      .execute(),
  );
}

/** A stored grant, or a revoke OpenFGA has not applied yet: the subject still has access. */
const inForce = (eb: ExpressionBuilder<DB, "relationship_version">) => eb.or([eb("op", "=", "grant"), eb("revoke_pending", "=", true)]);

/** Where a page of {@link listGrants} ended. */
export type GrantCursor = Pick<RelationshipKey, "relation" | "subject">;

/**
 * Up to `limit` relationships of `object` whose stored op is a grant, or a revoke OpenFGA has not applied yet (the
 * subject still has access), in the caller's tenant, ordered by relation and subject and starting after `after`. It reads the primary key's order, in its own short transaction.
 */
export async function listGrants(db: Db<DB>, ctx: TxContext, object: string, limit: number, after?: GrantCursor): Promise<GrantCursor[]> {
  return db.tx(ctx, (trx) => {
    let q = trx.selectFrom("relationship_version").select(["relation", "subject"]).where("object", "=", object).where(inForce);
    if (after !== undefined) q = q.where((eb) => eb(eb.refTuple("relation", "subject"), ">", eb.tuple(after.relation, after.subject)));
    return q.orderBy("relation").orderBy("subject").limit(limit).execute();
  });
}

/**
 * Up to `limit` objects of `type` that `subject` holds `relation` on, by the same rule as {@link listGrants}, in the caller's
 * tenant, in order of object and starting after `after`. No index leads with the subject, so it reads the tenant's rows: an
 * admin asks this now and then, about an organisation of a few hundred people.
 */
export async function listHeld(db: Db<DB>, ctx: TxContext, held: { type: string; relation: string; subject: string }, limit: number, after?: string): Promise<string[]> {
  return db.tx(ctx, async (trx) => {
    let q = trx
      .selectFrom("relationship_version")
      .select("object")
      .where("subject", "=", held.subject)
      .where("relation", "=", held.relation)
      .where((eb) => eb.fn<boolean>("starts_with", ["object", eb.val(`${held.type}:`)]))
      .where(inForce);
    if (after !== undefined) q = q.where("object", ">", after);
    return (await q.orderBy("object").limit(limit).execute()).map((r) => r.object);
  });
}
