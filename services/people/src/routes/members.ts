import type { GrantTrxExtras } from "@outer-pale/chassis-authz";
import type { EventsTrx } from "@outer-pale/chassis-events";
import { problem, ProblemException, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type from "typebox";
import type { DB } from "../db-types.ts";
import { db, organisations } from "../db.ts";
import { organisationChanged, PERSON_ACTION, type PersonAudit } from "../events/organisation.ts";
import type { Member } from "../keycloak.ts";
import { byDeadline, inTurn } from "../turns.ts";
import { person as shown } from "./people.ts";
import { askKeycloak, Id, notSent, page, PageQuery, requireAdmin, type Request, type Runtime } from "./shared.ts";

// What an organisation admin may see of the people in it and do to them (plan 3.5; docs/designs/org-admin.md, "Admins and accounts").

const MemberShown = Type.Object({
  id: Type.String(),
  name: Type.Optional(Type.String()),
  email: Type.Optional(Type.String()),
  /** `deactivated`: they can't sign in. */
  status: Type.Union([Type.Literal("active"), Type.Literal("deactivated")]),
  admin: Type.Boolean(),
});

/** The organisation's row, read in a transaction beside the request's own: an idempotent request may have only one. */
const organisation = (request: Request) =>
  db().tx({ caller: request.caller }, (trx) => trx.selectFrom("organisations").select(["version", "admins", "admins_leaving"]).executeTakeFirstOrThrow());

/** Someone deactivated whose removal as an admin has started is shown as removed: reactivating them finishes it. */
const show = (member: Member, { admins, admins_leaving }: { admins: readonly string[]; admins_leaving: readonly string[] }) => ({
  ...shown(member),
  status: member.enabled ? ("active" as const) : ("deactivated" as const),
  admin: admins.includes(member.id) && (member.enabled || !admins_leaving.includes(member.id)),
});

const notFound = () => new ProblemException(problem("not-found", 404, { detail: "Nobody in your organisation has this id." }));
const refused = (code: string, detail: string) => new ProblemException(problem(code, 409, { detail }));
const deactivated = () => refused("member-deactivated", "This person is deactivated.");

/**
 * `GET /v1/people/members`: everyone in the caller's organisation, active or deactivated, and whether they are an admin, in
 * order of id, for its admins. `nextPageToken` is there when more follow. Invited people are in `GET /v1/people/invites`.
 */
export const listMembers = (runtime: () => Runtime): RouteDeclaration => ({
  method: "GET",
  path: "/v1/people/members",
  auth: "internal",
  callers: "person",
  schema: {
    query: PageQuery,
    response: { 200: Type.Object({ items: Type.Array(MemberShown), nextPageToken: Type.Optional(Type.String()) }) },
  },
  handler: async (request) => {
    const { keycloak, secret, authz } = runtime();
    await requireAdmin(request, authz);
    return page(request, secret, "members page token", async () => {
      const now = await organisation(request);
      return (await askKeycloak(request, (tenant, deadline) => keycloak.members(tenant, deadline))).map((m) => show(m, now));
    });
  },
});

/** `GET /v1/people/members/{id}`: one of them, for the organisation's admins. 404 when nobody in it has the id. */
export const member = (runtime: () => Runtime): RouteDeclaration => ({
  method: "GET",
  path: "/v1/people/members/{id}",
  auth: "internal",
  callers: "person",
  schema: { params: Id, response: { 200: MemberShown } },
  handler: async (request) => {
    const { keycloak, authz } = runtime();
    const { id } = request.params as { id: string };
    await requireAdmin(request, authz);
    const found = await askKeycloak(request, (tenant, deadline) => keycloak.member(tenant, id, deadline));
    if (found === undefined) throw notFound();
    return show(found, await organisation(request));
  },
});

interface Turn extends Runtime {
  request: Request;
  tenant: string;
  deadline: number;
  person: Member;
  members: Member[];
  organisation: Awaited<ReturnType<typeof organisation>>;
  /** Waits for a change in Keycloak no longer than the request may, and keeps the next change waiting until it has ended. */
  changing: <T>(change: Promise<T>) => Promise<T>;
}

/** The changes being made now, each by who asked, for what and under which Idempotency-Key. */
const running = new Set<string>();

/**
 * A change an admin makes to a person, with its audit record. One at a time in each organisation (src/turns.ts), so nothing
 * moves between a check and the change it allows. What is outside the database comes first and can't be undone by the
 * transaction, so a failure can leave part of it done. Every part can be made again, so sending the change again finishes it.
 * `make` gives the organisation's new admins when the change is about them. The answer has no name or email address: it is
 * stored under the request's Idempotency-Key, and Keycloak is the only store of those (ADR 0014, note of 25 Dec 2026).
 */
const change =
  (action: PersonAudit["action"], make: (turn: Turn) => Promise<string[] | undefined>) =>
  (runtime: () => Runtime): RouteDeclaration => ({
    method: "POST",
    path: `/v1/people/members/{id}/${action}`,
    auth: "internal",
    callers: "person",
    idempotent: "required",
    schema: { params: Id, body: Type.Object({}), response: { 200: Type.Object({ id: Type.String() }) } },
    handler: async (request) => {
      const { id } = request.params as { id: string };
      const { keycloak, authz } = runtime();
      const caller = request.caller.sub;
      // The chassis finds a repeated key once the first request has stored its answer. A repeat before that would email twice.
      const mine = JSON.stringify([caller, request.url, request.headers["idempotency-key"]]);
      if (running.has(mine)) {
        throw new ProblemException(problem("idempotency-in-progress", 409, { detail: "A request with this Idempotency-Key is still running.", retryable: true }));
      }
      running.add(mine);
      try {
        await requireAdmin(request, authz);
        return await askKeycloak(request, (tenant, deadline) =>
          inTurn(tenant, deadline, async (hold) => {
            const now = await organisation(request);
            // An admin removed while this request waited for its turn. One whose own removal has started may change nobody else, nor undo it.
            const finishing = id === caller && action !== "make-admin";
            if (!now.admins.includes(caller) || (now.admins_leaving.includes(caller) && !finishing)) throw new ProblemException(problem("forbidden", 403));
            const members = await keycloak.members(tenant, deadline);
            const person = members.find((m) => m.id === id);
            if (person === undefined) throw notFound();
            const changing = <T>(work: Promise<T>) => byDeadline(hold(work), deadline);
            const admins = await make({ ...runtime(), request, tenant, deadline, person, members, organisation: now, changing });
            return db().tx(request, async (plain) => {
              const trx = plain as EventsTrx<DB> & GrantTrxExtras;
              if (admins !== undefined) {
                const admins_leaving = now.admins_leaving.filter((one) => one !== id);
                const changed = await trx.change(organisations, tenant, Number(now.version), () => ({ admins, admins_leaving }));
                await trx.publish(changed, organisationChanged.type, { id: tenant, version: changed.version });
                if (admins.includes(id)) await trx.grant(changed, { relation: "admin", user: `user:${id}` });
              }
              await trx.audit(PERSON_ACTION, 1, { action, person: id } satisfies PersonAudit);
              return { id };
            });
          }),
        );
      } finally {
        running.delete(mine);
      }
    },
  });

/**
 * Takes the admin role from the person, and gives the admins that are left. Refused with 409 `last-admin` when none of those
 * can sign in. The revoke goes to permissions before the change and stands when the change then fails (ADR 0022), so the
 * person is first noted as leaving, and from then on no other removal counts on them.
 */
async function leave({ authz, request, tenant, person, members, organisation: { version, admins, admins_leaving } }: Turn): Promise<string[]> {
  const left = admins.filter((one) => one !== person.id);
  if (!left.some((one) => !admins_leaving.includes(one) && members.some((m) => m.id === one && m.enabled))) {
    throw refused("last-admin", "Nobody else is an admin of your organisation.");
  }
  if (!admins_leaving.includes(person.id)) {
    await db().tx({ caller: request.caller }, (trx) => trx.updateTable("organisations").set({ admins_leaving: [...admins_leaving, person.id] }).execute());
  }
  // authz.revoke compares If-Match with the row. The app never sees the row's version, so the one read in this turn is it.
  request.headers["if-match"] = `"${version}"`;
  await authz.revoke(request, { aggregate: organisations, id: tenant }, { relation: "admin", user: `user:${person.id}` });
  return left;
}

/**
 * `POST /v1/people/members/{id}/make-admin`: makes an active person an admin, for the organisation's admins. 409
 * `member-deactivated` for anyone else in it. The role can take a moment to work: see `trx.grant`.
 */
export const makeAdmin = change("make-admin", async ({ person, organisation: { admins } }) => {
  if (!person.enabled) throw deactivated();
  return [...admins.filter((one) => one !== person.id), person.id];
});

/** `POST /v1/people/members/{id}/remove-admin`: 409 `last-admin` when no active admin would be left. An admin may remove themselves. */
export const removeAdmin = change("remove-admin", leave);

/**
 * `POST /v1/people/members/{id}/deactivate`: turns the person's account off and signs them out everywhere. An access token they
 * already have works until it runs out, about a minute (64 s measured). An admin stops being one first, so that they can't use that minute
 * to undo it, and is not one again when reactivated: 409 `last-admin` when no active admin would be left. What they own stays theirs.
 */
export const deactivate = change("deactivate", async (turn) => {
  const { keycloak, person, deadline, changing, organisation: { admins } } = turn;
  const left = admins.includes(person.id) ? await leave(turn) : undefined;
  await changing(keycloak.setEnabled(person, false, deadline));
  // Ends the sessions too: they would work again once the account is turned back on.
  await changing(keycloak.signOut(person, deadline));
  return left;
});

/**
 * `POST /v1/people/members/{id}/reactivate`: lets the person sign in again, with the password they had. A removal as an admin
 * that a stopped deactivation left half done is finished first, and so is the end of their sessions, which would work again.
 */
export const reactivate = change("reactivate", async (turn) => {
  const { keycloak, person, deadline, changing, organisation: { admins_leaving } } = turn;
  const left = admins_leaving.includes(person.id) ? await leave(turn) : undefined;
  if (!person.enabled) await changing(keycloak.signOut(person, deadline));
  await changing(keycloak.setEnabled(person, true, deadline));
  return left;
});

/**
 * `POST /v1/people/members/{id}/reset-password`: emails the person a link to choose a new password. The old one works until they do.
 * 409 `member-deactivated`, and 409 `no-email` when Keycloak has no address for them. 503 `email-not-sent` when the mail server did
 * not take it. Sent twice, both links work.
 */
export const resetPassword = change("reset-password", async ({ keycloak, person, deadline, changing }) => {
  if (!person.enabled) throw deactivated();
  if (!person.email) throw refused("no-email", "This person has no email address.");
  if ((await changing(keycloak.sendReset(person, deadline))) === "unsent") throw notSent();
  return undefined;
});
