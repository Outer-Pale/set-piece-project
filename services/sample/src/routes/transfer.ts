import type { GrantTrxExtras } from "@outer-pale/chassis-authz";
import type { EventsTrx } from "@outer-pale/chassis-events";
import { ifMatch, problem, ProblemException, setEtag, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type from "typebox";
import { access, EXAMPLE_TYPE, grantsOn, isActiveColleague, ownedBy, requireAdmin } from "../authz.ts";
import type { DB } from "../db-types.ts";
import { db, examples } from "../db.ts";
import { exampleChanged } from "../events/example.ts";

// What an organisation admin may do with what other people own (plan 3.11; docs/designs/org-admin.md, "Transferring an item").

type Request = Parameters<RouteDeclaration["handler"]>[0];

const Id = Type.String({ pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" });
/** The most objects permissions gives in one call. */
const MAX_OWNED = 500;

/** The caller alone, for a transaction beside the request's own: an idempotent request may have only one. */
const beside = (request: Request) => ({ caller: request.caller });

/**
 * `GET /v1/owners/{person}/examples`: the name, type and version of every example a person owns, for an admin of the
 * organisation only (403, audited; ADR 0022, note of 25 December 2026). It opens nothing: an admin reads an example only when
 * it is shared with them. permissions knows who owns what. The examples a stopped transfer left without an owner come
 * on the last page, so one marked while the list is being read is never missed; it can be there twice, and the last page can hold
 * more than `pageSize`. Deleted ones are left out, so a page can also hold fewer, or none. Only a missing `nextPageToken` means the end; a list that cannot be read is a retryable 503, never an empty one.
 */
export const listOwned: RouteDeclaration = {
  method: "GET",
  path: "/v1/owners/{person}/examples",
  auth: "internal",
  callers: "person",
  idempotent: "optional",
  schema: {
    params: Type.Object({ person: Id }),
    query: Type.Object({
      pageSize: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_OWNED, default: MAX_OWNED })),
      pageToken: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })),
    }),
    response: {
      200: Type.Object({
        items: Type.Array(Type.Object({ id: Type.String(), type: Type.Literal("example"), name: Type.String(), version: Type.Number() })),
        nextPageToken: Type.Optional(Type.String()),
      }),
    },
  },
  handler: async (request) => {
    const { person } = request.params as { person: string };
    const { pageSize = MAX_OWNED, pageToken } = request.query as { pageSize?: number; pageToken?: string };
    await requireAdmin(request);
    const { ids, nextPageToken } = await ownedBy(request, person, { pageSize, ...(pageToken === undefined ? {} : { pageToken }) });
    const rows = await db().tx(request, (trx) =>
      trx
        .selectFrom("examples")
        .select(["id", "name", "version"])
        .where((eb) => {
          const held = ids.length === 0 ? eb.lit(false) : eb("id", "in", ids);
          return nextPageToken === undefined ? eb.or([held, eb("transfer_from", "=", person)]) : held;
        })
        .orderBy("id")
        .execute(),
    );
    return {
      items: rows.map((r) => ({ id: r.id, type: "example" as const, name: r.name, version: Number(r.version) })),
      ...(nextPageToken === undefined ? {} : { nextPageToken }),
    };
  },
};

/** Everyone permissions holds as an owner of the example. Relations come in order, so owners come before anything else. */
async function ownersOf(request: Request, id: string): Promise<string[]> {
  const { items } = await grantsOn(request, `${EXAMPLE_TYPE}:${id}`, { pageSize: 100 });
  return items.filter((g) => g.relation === "owner").map((g) => g.user.replace(/^user:/, ""));
}

/**
 * `POST /v1/examples/{id}/transfer`: gives an example from its owner, `from`, to another active colleague, `to`, for an admin of
 * the organisation only (403, audited). `If-Match` and `Idempotency-Key` are required. One example a call, so each has an answer:
 *
 * - 200: `to` owns it, also when they did already, so a repeat after a lost answer is safe;
 * - 400 `new-owner-is-you` (Harry, 28 December 2026) or `new-owner-not-active`;
 * - 404, or 409 `not-the-owner`: it was deleted, or somebody else has it now;
 * - 409 `not-linked`, 412, 503: not decided, and the call can be made again. A 412 can also mean that an earlier, overlapping
 *   call moved it: asked again, that one answers 200.
 *
 * As in `unshareExample` the revoke goes to permissions before the change. `transfer_from` is set before that, because a change
 * that then fails would otherwise leave the example with no owner and on nobody's list.
 */
export const transferExample: RouteDeclaration = {
  method: "POST",
  path: "/v1/examples/{id}/transfer",
  auth: "internal",
  callers: "person",
  idempotent: "required",
  schema: {
    params: Type.Object({ id: Id }),
    body: Type.Object({ from: Id, to: Id }),
    response: { 200: Type.Object({ id: Type.String(), version: Type.Number() }) },
  },
  handler: async (request, reply) => {
    const { id } = request.params as { id: string };
    const { from, to } = request.body as { from: string; to: string };
    const expected = ifMatch(request);
    await requireAdmin(request);
    const refuse = (code: string, status: number, detail: string, retryable = false) => new ProblemException(problem(code, status, { detail, retryable }));
    if (to === request.caller?.sub) throw refuse("new-owner-is-you", 400, "An admin can't transfer an example to themselves.");

    const row = await db().tx(beside(request), (trx) => trx.selectFrom("examples").select(["version", "transfer_from"]).where("id", "=", id).executeTakeFirst());
    if (row === undefined) throw new ProblemException(problem("not-found", 404));
    const owners = await ownersOf(request, id);
    const unfinished = row.transfer_from === from;
    if (!unfinished && owners.includes(to) && (to === from || !owners.includes(from))) {
      return db().tx(request, async () => {
        setEtag(reply, row.version);
        return { id, version: Number(row.version) };
      });
    }
    if (!unfinished && !owners.includes(from)) {
      // No owner and no unfinished transfer: the last change of owner has not reached permissions yet.
      if (owners.length === 0 && row.transfer_from === null) throw refuse("authz-unavailable", 503, "The last change of owner is still being applied.", true);
      throw refuse("not-the-owner", 409, "This example is not theirs to transfer now.");
    }
    const { tenant } = request.caller;
    if (!(await access().can(request, "can_transfer", { type: EXAMPLE_TYPE, id, tenant }))) {
      throw refuse("not-linked", 409, "This example is not linked to your organisation yet.", true);
    }
    if (!(await isActiveColleague(request, to))) throw refuse("new-owner-not-active", 400, "The new owner has no active account in your organisation.");
    if (Number(row.version) !== expected) throw new ProblemException(problem("precondition-failed", 412));

    await db().tx(beside(request), (trx) => trx.updateTable("examples").set({ transfer_from: from }).where("id", "=", id).where("version", "=", String(expected)).execute());
    await access().revoke(request, { aggregate: examples, id }, { relation: "owner", user: `user:${from}` });
    return db().tx(request, async (plain) => {
      const trx = plain as EventsTrx<DB> & GrantTrxExtras;
      const changed = await trx.change(examples, id, expected, () => ({ transfer_from: null }));
      const { name } = changed.row as { name: string };
      await trx.publish(changed, exampleChanged.type, { id, name, version: changed.version });
      await trx.grant(changed, { relation: "owner", user: `user:${to}` });
      setEtag(reply, changed.version);
      return { id, version: changed.version };
    });
  },
};
