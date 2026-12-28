import { OutboundDeadline, UpstreamError } from "@outer-pale/chassis-core";
import type { EventsTrx } from "@outer-pale/chassis-events";
import { problem, ProblemException, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type from "typebox";
import type { DB } from "../db-types.ts";
import { db } from "../db.ts";
import { INVITE_ACTION, type InviteAudit } from "../events/organisation.ts";
import type { Invite as KeycloakInvite, Keycloak } from "../keycloak.ts";
import { byDeadline, inTurn } from "../turns.ts";
import { fullName } from "./people.ts";
import { askKeycloak, called, page, PageQuery, requireAdmin, type Request, type Runtime } from "./shared.ts";

const Id = Type.Object({ id: Type.String({ pattern: "^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$" }) });
const Email = Type.String({ maxLength: 255, pattern: "^\\s*[^\\s@]+@[^\\s@]+\\s*$" });
/** Not blank, and none of the characters Keycloak refuses in a name when the person types their own. */
const Name = Type.String({ maxLength: 255, pattern: '^(?=.*\\S)[^<>&"$%!#?§;*~/\\\\|^=\\[\\]{}()\\u0000-\\u001f\\u007f]*$' });
/**
 * An invite as the changes answer with it. It has no name or email address, because an answer is stored under its
 * Idempotency-Key and Keycloak is the only store of those (ADR 0014, note of 25 Dec 2026).
 */
const Sent = Type.Object({
  id: Type.String(),
  /** `expired`: its link ran out before it was used. */
  status: Type.Union([Type.Literal("invited"), Type.Literal("expired")]),
  sentAt: Type.String({ format: "date-time" }),
  expiresAt: Type.String({ format: "date-time" }),
});
const Invite = Type.Object({ ...Sent.properties, name: Type.Optional(Type.String()), email: Type.String() });

const show = (invite: KeycloakInvite) => ({
  id: invite.id,
  status: invite.status === "PENDING" ? ("invited" as const) : ("expired" as const),
  sentAt: new Date(invite.sentDate * 1000).toISOString(),
  expiresAt: new Date(invite.expiresAt * 1000).toISOString(),
});

const gone = () => new ProblemException(problem("not-found", 404, { detail: "This invite was used, cancelled or sent again." }));
const notSent = () => new ProblemException(problem("email-not-sent", 503, { retryable: true, detail: "The mail server did not take the email." }));
/** `personId` is there when the address belongs to someone in the organisation, so the app can open their page. */
const refused = (code: string, detail: string, personId?: string) =>
  new ProblemException({ ...problem(code, 409, { detail }), ...(personId === undefined ? {} : { personId }) });

interface Turn {
  keycloak: Keycloak;
  tenant: string;
  deadline: number;
  /** Waits for an email no longer than the request may, and keeps the next change waiting until it has ended. */
  sending: <T>(send: Promise<T>) => Promise<T>;
}

/**
 * Makes one change to the organisation's invites, and its audit record. One at a time in each organisation (src/turns.ts).
 * Keycloak's change comes first and can't be undone by the transaction, so when the record can't be stored the change stands,
 * and trying again finds it. A change that ends after its request failed has no record either. The transaction is open
 * meanwhile, so the answer is stored under the request's Idempotency-Key.
 */
async function change<T>(request: Request, { keycloak, authz }: Runtime, make: (turn: Turn) => Promise<{ body: T; audit: InviteAudit }>): Promise<T> {
  await requireAdmin(request, authz);
  const { tenant, deadline } = called(request);
  return askKeycloak(request, () =>
    inTurn(tenant, deadline, (hold) =>
      db().tx(request, async (plain) => {
        const { body, audit } = await make({ keycloak, tenant, deadline, sending: (send) => byDeadline(hold(send), deadline) });
        await (plain as EventsTrx<DB>).audit(INVITE_ACTION, 1, audit);
        return body;
      }),
    ),
  );
}

/** Refuses an email address that has an account already. Keycloak would email that account a link to join as it is. */
async function refuseAccount({ keycloak, tenant, deadline }: Turn, email: string): Promise<void> {
  const account = await keycloak.accountWithEmail(email, deadline);
  if (account === undefined) return;
  const member = await keycloak.member(tenant, account, deadline);
  if (member === undefined) throw refused("email-unavailable", "This email address can't be invited.");
  if (!member.enabled) throw refused("member-deactivated", "This email address belongs to someone who was deactivated.", member.id);
  throw refused("already-member", "This email address belongs to someone in your organisation.", member.id);
}

/**
 * Waits for `send`, and gives the invite now at `email`, or Keycloak's reason for not sending. `old` is the invite it replaces.
 * When Keycloak's answer is lost, or the new invite can't be found, the email may have gone: that is a 504, never a failure.
 */
async function sent<R extends string>({ keycloak, tenant, deadline, sending }: Turn, email: string, old: string | undefined, send: Promise<"sent" | R>): Promise<KeycloakInvite | R> {
  const answer = await sending(send).catch((error: unknown) => {
    if (error instanceof UpstreamError) return "sent" as const;
    throw error;
  });
  if (answer !== "sent") return answer;
  const invite = await keycloak.inviteTo(tenant, email, deadline).catch(() => undefined);
  if (invite === undefined || invite.id === old) throw new OutboundDeadline("keycloak");
  return invite;
}

/**
 * `GET /v1/people/invites`: the invites of the caller's organisation that nobody has used, expired ones included, in order of
 * id, for its admins. `nextPageToken` is there when more follow.
 */
export const listInvites = (runtime: () => Runtime): RouteDeclaration => ({
  method: "GET",
  path: "/v1/people/invites",
  auth: "internal",
  callers: "person",
  schema: {
    query: PageQuery,
    response: { 200: Type.Object({ items: Type.Array(Invite), nextPageToken: Type.Optional(Type.String()) }) },
  },
  handler: async (request) => {
    const { keycloak, secret, authz } = runtime();
    await requireAdmin(request, authz);
    return page(request, secret, "invites page token", async () =>
      (await askKeycloak(request, (tenant, deadline) => keycloak.invites(tenant, deadline))).map((i) => ({ ...show(i), ...fullName(i), email: i.email })),
    );
  },
});

/**
 * `POST /v1/people/invites`: emails someone a link to make an account in the caller's organisation, for its admins. An expired
 * invite to the same address is replaced. Refused with a 409 of its own code when the address has an open invite
 * (`already-invited`), or belongs to someone in the organisation (`already-member`, `member-deactivated`, both with
 * `personId`) or to an account outside it (`email-unavailable`). `email-not-sent` (503) means nothing was stored;
 * `deadline-exceeded` (504) that the email may still go, and trying again waits for it.
 */
export const sendInvite = (runtime: () => Runtime): RouteDeclaration => ({
  method: "POST",
  path: "/v1/people/invites",
  auth: "internal",
  callers: "person",
  idempotent: "required",
  schema: { body: Type.Object({ email: Email, firstName: Name, lastName: Name }), response: { 201: Sent } },
  handler: (request, reply) => {
    const body = request.body as { email: string; firstName: string; lastName: string };
    // Keycloak keeps email addresses in lower case.
    const to = { email: body.email.trim().toLowerCase(), firstName: body.firstName.trim(), lastName: body.lastName.trim() };
    return change(request, runtime(), async (turn) => {
      const { keycloak, tenant, deadline } = turn;
      await refuseAccount(turn, to.email);
      const invited = () => refused("already-invited", "This email address has an invite that still works.");
      const old = await keycloak.inviteTo(tenant, to.email, deadline);
      if (old?.status === "PENDING") throw invited();
      const invite = await sent(turn, to.email, old?.id, keycloak.sendInvite(tenant, to, deadline));
      if (invite === "unsent") throw notSent();
      if (invite === "taken") throw invited();
      if (invite === "invalid") {
        const errors = [{ pointer: "/email", detail: "not an email address" }];
        throw new ProblemException(problem("validation-failed", 400, { detail: "The request failed validation.", errors }));
      }
      reply.code(201);
      return { body: show(invite), audit: { action: "send", invite: invite.id } };
    });
  },
});

/**
 * `POST /v1/people/invites/{id}/resend`: emails a new link, and the old one stops working. For admins. The answer is the invite
 * under its new id. 404 when the invite was used, cancelled or sent again, or its address has an account by now, which
 * Keycloak would email a link to join as it is. `email-not-sent` (503) leaves the old link working.
 */
export const resendInvite = (runtime: () => Runtime): RouteDeclaration => ({
  method: "POST",
  path: "/v1/people/invites/{id}/resend",
  auth: "internal",
  callers: "person",
  idempotent: "required",
  schema: { params: Id, body: Type.Object({}), response: { 200: Sent } },
  handler: (request) => {
    const { id } = request.params as { id: string };
    return change(request, runtime(), async (turn) => {
      const { keycloak, tenant, deadline } = turn;
      const old = await keycloak.invite(tenant, id, deadline);
      if (old === undefined) throw gone();
      const email = old.email.toLowerCase();
      if ((await keycloak.accountWithEmail(email, deadline)) !== undefined) throw gone();
      const invite = await sent(turn, email, id, keycloak.resendInvite(tenant, id, deadline));
      if (invite === "unsent") throw notSent();
      if (invite === "gone") throw gone();
      return { body: show(invite), audit: { action: "resend", invite: invite.id, replaces: id } };
    });
  },
});

/**
 * `DELETE /v1/people/invites/{id}`: stops an invite's link, even while the person has its form open. For admins. Their address
 * can be invited again. 404 when the invite was used, cancelled or sent again.
 */
export const cancelInvite = (runtime: () => Runtime): RouteDeclaration => ({
  method: "DELETE",
  path: "/v1/people/invites/{id}",
  auth: "internal",
  callers: "person",
  idempotent: "required",
  schema: { params: Id, response: { 200: Type.Object({ id: Type.String() }) } },
  handler: (request) => {
    const { id } = request.params as { id: string };
    return change(request, runtime(), async ({ keycloak, tenant, deadline }) => {
      if (!(await keycloak.cancelInvite(tenant, id, deadline))) throw gone();
      return { body: { id }, audit: { action: "cancel", invite: id } };
    });
  },
});
