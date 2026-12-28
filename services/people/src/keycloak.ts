import type { Outbound, OutboundResponse } from "@outer-pale/chassis-core";
import Type, { type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

const REALM = "setpiece";
const CLIENT = "setpiece-people";
const ADMIN = `/admin/realms/${REALM}`;
/** How many people or invites one call to Keycloak asks for. */
const PER_CALL = 1000;
/**
 * How long Keycloak may take over an email or a change to an account. The caller stops waiting sooner, but the service goes on
 * listening, so that it knows when the next change is safe (src/turns.ts). Keycloak waits up to 3 s for each step with the
 * mail server (platform/generate/realm.ts, SMTP_TIMEOUT_MS).
 */
const CHANGE_BUDGET_MS = 60_000;
/** Keycloak's answer when the mail server did not take an invite. */
const UNSENT = "500 Failed to send invite email";
/** The same for a password reset. */
const RESET_UNSENT = "500 Failed to send execute actions email";
/** How long an admin's password reset link works: as long as the one a person asks for (platform/generate/realm.ts, plan 1.5). A second one leaves the first working, so it isn't longer. */
const RESET_LASTS_S = 1800;
/** The app's own Keycloak client. Naming it puts a link back to the app on the page that ends a reset. */
const APP_CLIENT = "setpiece-alpha-web";
/** A token is replaced this long before it runs out. */
const TOKEN_MARGIN_MS = 30_000;

const Token = Type.Object({ access_token: Type.String({ minLength: 1 }), expires_in: Type.Number() });
const Organizations = Type.Array(Type.Object({ id: Type.String({ minLength: 1 }) }));
const Member = Type.Object({
  id: Type.String({ minLength: 1 }),
  username: Type.String({ minLength: 1 }),
  enabled: Type.Boolean(),
  firstName: Type.Optional(Type.String()),
  lastName: Type.Optional(Type.String()),
  email: Type.Optional(Type.String()),
});
export type Member = Static<typeof Member>;

const Account = Type.Object({ id: Type.String({ minLength: 1 }), email: Type.String() });
/** An invite nobody has used. The dates are in epoch seconds. */
const Invite = Type.Object({
  id: Type.String({ minLength: 1 }),
  email: Type.String({ minLength: 1 }),
  firstName: Type.Optional(Type.String()),
  lastName: Type.Optional(Type.String()),
  sentDate: Type.Number(),
  expiresAt: Type.Number(),
  status: Type.Union([Type.Literal("PENDING"), Type.Literal("EXPIRED")]),
});
export type Invite = Static<typeof Invite>;

/** Keycloak answered, but not with something the service can trust. The message never holds the answer. */
export class KeycloakFault extends Error {
  override readonly name = "KeycloakFault";
}

export interface Keycloak {
  /** Every member of the tenant's organisation, active or not. Never empty: see {@link createKeycloak}. */
  members(tenant: string, deadline: number): Promise<Member[]>;
  /** One member of the tenant's organisation, or `undefined` when the person is not in it. */
  member(tenant: string, person: string, deadline: number): Promise<Member | undefined>;
  /** The member with this username, or `undefined` when there is none. Too few rights look the same as none. */
  memberNamed(tenant: string, username: string, deadline: number): Promise<Member | undefined>;
  /** The id of the account with this email address, in lower case, in any organisation or none. */
  accountWithEmail(email: string, deadline: number): Promise<string | undefined>;
  /** Every invite nobody has used, expired ones included. */
  invites(tenant: string, deadline: number): Promise<Invite[]>;
  /** The invite sent to this email address, in lower case. Keycloak keeps at most one. */
  inviteTo(tenant: string, email: string, deadline: number): Promise<Invite | undefined>;
  invite(tenant: string, id: string, deadline: number): Promise<Invite | undefined>;
  /**
   * Emails an invite, replacing an expired one to the same address. `invalid`: that isn't an email address. `taken`: it has
   * an invite or a member. `unsent`: the mail server did not take it, and no invite is kept. It can outlast `deadline`,
   * which covers only what comes before the email.
   */
  sendInvite(tenant: string, to: { email: string; firstName: string; lastName: string }, deadline: number): Promise<"sent" | "invalid" | "taken" | "unsent">;
  /** Emails a new link in place of the old one, under a new id. `gone`: it was used or cancelled, or its person has joined. `unsent` keeps the old invite and its link. As slow as `sendInvite`. */
  resendInvite(tenant: string, id: string, deadline: number): Promise<"sent" | "gone" | "unsent">;
  /** Stops an invite's link. `false` when there is no such invite. */
  cancelInvite(tenant: string, id: string, deadline: number): Promise<boolean>;
  /** Turns an account on or off. While it is off nobody can sign in with it or get it a new token. Nothing else about it changes. */
  setEnabled(member: Member, enabled: boolean, deadline: number): Promise<void>;
  /** Ends every session of the person. A password reset link they were emailed isn't one: it is refused only while the account is off. */
  signOut(member: Member, deadline: number): Promise<void>;
  /** Emails the person a link to choose a new password. `unsent`: the mail server did not take it. */
  sendReset(member: Member, deadline: number): Promise<"sent" | "unsent">;
}

/**
 * The only code on the platform that asks Keycloak about people (ADR 0014, note of 25 Dec 2026). Its login can read the
 * whole realm, and change any organisation or person in it, so every call here but `accountWithEmail` goes through the
 * organisation of the caller's own tenant, and a change to a person takes a {@link Member}, which only those calls give.
 * `deadline` is in epoch ms. A change to a person can outlast it.
 */
export function createKeycloak({ outbound, secret }: { outbound: Outbound; secret: string }): Keycloak {
  let token: { value: string; until: number } | undefined;

  const parse = <S extends TSchema>(schema: S, response: OutboundResponse, what: string): Static<S> => {
    if (response.status !== 200) throw new KeycloakFault(`${what}: HTTP ${response.status}`);
    let body: unknown;
    try {
      body = JSON.parse(response.body.toString("utf8"));
    } catch {
      throw new KeycloakFault(`${what}: the answer is not JSON`);
    }
    if (!Value.Check(schema, body)) throw new KeycloakFault(`${what}: the answer has an unexpected shape`);
    return body as Static<S>;
  };

  /** What an answer means, by status, or by status and Keycloak's message, up to any colon, where one status has several causes. */
  const outcome = <T>({ status, body }: OutboundResponse, known: Record<string, T>, what: string): T => {
    const message = /"errorMessage":"([^":]*)/.exec(body.toString("utf8"))?.[1];
    const meaning = known[status] ?? known[`${status} ${message}`];
    if (meaning === undefined) throw new KeycloakFault(`${what}: HTTP ${status}`);
    return meaning;
  };

  const accessToken = async (deadline: number): Promise<string> => {
    if (token !== undefined && Date.now() < token.until) return token.value;
    const response = await outbound.request("keycloak", {
      method: "POST",
      path: `/realms/${REALM}/protocol/openid-connect/token`,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: CLIENT, client_secret: secret }).toString(),
      remainingMs: deadline - Date.now(),
    });
    const body = parse(Token, response, "token");
    token = { value: body.access_token, until: Date.now() + body.expires_in * 1000 - TOKEN_MARGIN_MS };
    return token.value;
  };

  const call = async (
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    deadline: number,
    { form, json, budgetMs }: { form?: Record<string, string>; json?: unknown; budgetMs?: number } = {},
  ): Promise<OutboundResponse> => {
    const send = async () =>
      outbound.request("keycloak", {
        method,
        path: `${ADMIN}${path}`,
        headers: {
          authorization: `Bearer ${await accessToken(deadline)}`,
          ...(form && { "content-type": "application/x-www-form-urlencoded" }),
          ...(json !== undefined && { "content-type": "application/json" }),
        },
        ...(form && { body: new URLSearchParams(form).toString() }),
        ...(json !== undefined && { body: JSON.stringify(json) }),
        remainingMs: budgetMs ?? deadline - Date.now(),
      });
    const response = await send();
    if (response.status !== 401) return response;
    // Keycloak no longer takes a token it issued, for example after its keys changed: try once with a new one.
    token = undefined;
    return send();
  };
  const get = (path: string, deadline: number) => call("GET", path, deadline);

  const account = (person: string) => `/users/${encodeURIComponent(person)}`;

  const organization = async (tenant: string, deadline: number): Promise<string> => {
    const found = parse(Organizations, await get(`/organizations?q=${encodeURIComponent(`tenant_id:${tenant}`)}`, deadline), "organization");
    const [only] = found;
    if (only === undefined || found.length > 1) throw new KeycloakFault(`organization: ${found.length} found for the tenant`);
    return `/organizations/${encodeURIComponent(only.id)}`;
  };

  /** Every item of a list Keycloak gives in pages. By id, because one that comes or goes between two calls moves the others along, and one of them comes back twice. */
  const all = async <S extends TSchema>(item: S, path: string, deadline: number, what: string): Promise<Static<S>[]> => {
    const found = new Map<string, Static<S>>();
    for (let first = 0; ; first += PER_CALL) {
      const page = parse(Type.Array(item), await get(`${path}?first=${first}&max=${PER_CALL}`, deadline), what) as Static<S>[];
      for (const one of page) found.set((one as { id: string }).id, one);
      if (page.length < PER_CALL) return [...found.values()];
    }
  };

  return {
    async members(tenant, deadline) {
      const found = await all(Member, `${await organization(tenant, deadline)}/members`, deadline, "members");
      // With too few rights Keycloak answers 200 and an empty list. The caller is a member, so nobody at all is a fault.
      if (found.length === 0) throw new KeycloakFault("members: none returned, which can mean missing rights");
      return found;
    },
    async member(tenant, person, deadline) {
      const response = await get(`${await organization(tenant, deadline)}/members/${encodeURIComponent(person)}`, deadline);
      // Only an outsider is a 404: with too few rights Keycloak 26.8.2 answers 403 here, tried on the real one.
      return response.status === 404 ? undefined : parse(Member, response, "member");
    },
    async memberNamed(tenant, username, deadline) {
      const path = `${await organization(tenant, deadline)}/members?search=${encodeURIComponent(username)}&exact=true&max=${PER_CALL}`;
      // An exact search also finds the people whose email, first name or last name this is. Keycloak keeps usernames in lower case.
      return parse(Type.Array(Member), await get(path, deadline), "members").find((m) => m.username === username.toLowerCase());
    },
    async accountWithEmail(email, deadline) {
      const found = parse(Type.Array(Account), await get(`/users?email=${encodeURIComponent(email)}&exact=true`, deadline), "account");
      return found.find((a) => a.email.toLowerCase() === email)?.id;
    },
    async invites(tenant, deadline) {
      return all(Invite, `${await organization(tenant, deadline)}/invitations`, deadline, "invites");
    },
    async inviteTo(tenant, email, deadline) {
      const path = `${await organization(tenant, deadline)}/invitations?email=${encodeURIComponent(email)}`;
      return parse(Type.Array(Invite), await get(path, deadline), "invite").find((i) => i.email.toLowerCase() === email);
    },
    async invite(tenant, id, deadline) {
      const response = await get(`${await organization(tenant, deadline)}/invitations/${encodeURIComponent(id)}`, deadline);
      return response.status === 404 ? undefined : parse(Invite, response, "invite");
    },
    async sendInvite(tenant, to, deadline) {
      const path = `${await organization(tenant, deadline)}/members/invite-user`;
      const response = await call("POST", path, deadline, { form: to, budgetMs: CHANGE_BUDGET_MS });
      return outcome(response, { 204: "sent", "400 Invalid email format": "invalid", 409: "taken", [UNSENT]: "unsent" }, "send invite");
    },
    async resendInvite(tenant, id, deadline) {
      const path = `${await organization(tenant, deadline)}/invitations/${encodeURIComponent(id)}/resend`;
      const response = await call("POST", path, deadline, { budgetMs: CHANGE_BUDGET_MS });
      return outcome(response, { 204: "sent", 404: "gone", 409: "gone", [UNSENT]: "unsent" }, "resend invite");
    },
    async cancelInvite(tenant, id, deadline) {
      const response = await call("DELETE", `${await organization(tenant, deadline)}/invitations/${encodeURIComponent(id)}`, deadline);
      return outcome(response, { 204: true, 404: false }, "cancel invite");
    },
    async setEnabled({ id }, enabled, deadline) {
      outcome(await call("PUT", account(id), deadline, { json: { enabled }, budgetMs: CHANGE_BUDGET_MS }), { 204: true }, "turn account on or off");
    },
    async signOut({ id }, deadline) {
      outcome(await call("POST", `${account(id)}/logout`, deadline, { budgetMs: CHANGE_BUDGET_MS }), { 204: true }, "sign out");
    },
    async sendReset({ id }, deadline) {
      const path = `${account(id)}/execute-actions-email?lifespan=${RESET_LASTS_S}&client_id=${APP_CLIENT}`;
      const response = await call("PUT", path, deadline, { json: ["UPDATE_PASSWORD"], budgetMs: CHANGE_BUDGET_MS });
      return outcome(response, { 204: "sent", [RESET_UNSENT]: "unsent" }, "send password reset");
    },
  };
}
