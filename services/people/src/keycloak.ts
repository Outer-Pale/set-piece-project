import type { Outbound, OutboundResponse } from "@outer-pale/chassis-core";
import Type, { type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

const REALM = "setpiece";
const CLIENT = "setpiece-people";
const ADMIN = `/admin/realms/${REALM}/organizations`;
/** How many members one call to Keycloak asks for. */
const MEMBERS_PER_CALL = 1000;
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
}

/**
 * The only code on the platform that asks Keycloak about people (ADR 0014, note of 25 Dec 2026). Its login can read the
 * whole realm, so every call here goes through the organisation of the caller's own tenant. `deadline` is in epoch ms.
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

  const get = async (path: string, deadline: number): Promise<OutboundResponse> => {
    const send = async () =>
      outbound.request("keycloak", {
        method: "GET",
        path: `${ADMIN}${path}`,
        headers: { authorization: `Bearer ${await accessToken(deadline)}` },
        remainingMs: deadline - Date.now(),
      });
    const response = await send();
    if (response.status !== 401) return response;
    // Keycloak no longer takes a token it issued, for example after its keys changed: try once with a new one.
    token = undefined;
    return send();
  };

  const organization = async (tenant: string, deadline: number): Promise<string> => {
    const found = parse(Organizations, await get(`?q=${encodeURIComponent(`tenant_id:${tenant}`)}`, deadline), "organization");
    const [only] = found;
    if (only === undefined || found.length > 1) throw new KeycloakFault(`organization: ${found.length} found for the tenant`);
    return encodeURIComponent(only.id);
  };

  return {
    async members(tenant, deadline) {
      const org = await organization(tenant, deadline);
      // By id, because someone joining between two calls moves the others along, and one of them comes back twice.
      const all = new Map<string, Member>();
      for (let first = 0; ; first += MEMBERS_PER_CALL) {
        const page = parse(Type.Array(Member), await get(`/${org}/members?first=${first}&max=${MEMBERS_PER_CALL}`, deadline), "members");
        for (const member of page) all.set(member.id, member);
        if (page.length < MEMBERS_PER_CALL) break;
      }
      // With too few rights Keycloak answers 200 and an empty list. The caller is a member, so nobody at all is a fault.
      if (all.size === 0) throw new KeycloakFault("members: none returned, which can mean missing rights");
      return [...all.values()];
    },
    async member(tenant, person, deadline) {
      const response = await get(`/${await organization(tenant, deadline)}/members/${encodeURIComponent(person)}`, deadline);
      // Only an outsider is a 404: with too few rights Keycloak 26.8.2 answers 403 here, tried on the real one.
      return response.status === 404 ? undefined : parse(Member, response, "member");
    },
    async memberNamed(tenant, username, deadline) {
      const path = `/${await organization(tenant, deadline)}/members?search=${encodeURIComponent(username)}&exact=true&max=${MEMBERS_PER_CALL}`;
      // An exact search also finds the people whose email, first name or last name this is. Keycloak keeps usernames in lower case.
      return parse(Type.Array(Member), await get(path, deadline), "members").find((m) => m.username === username.toLowerCase());
    },
  };
}
