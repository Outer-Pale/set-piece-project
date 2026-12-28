import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
export const TENANT_EMPTY = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
export const SECRET = "test-people-secret";

export interface Member {
  id: string;
  username: string;
  enabled: boolean;
  firstName?: string;
  lastName?: string;
  email?: string;
}

/** Person `n`: ids sort in the order of `n`. */
export const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Answers for the parts of Keycloak 26.8.2 the service calls, as plan 2.2's check saw them (keycloak/init/people-login-check.sh). */
export interface FakeKeycloak {
  url: string;
  members: Map<string, Member[]>;
  /** Every call, as `METHOD path?query`. */
  calls: string[];
  tokensIssued: number;
  /** Makes every token issued so far invalid, as a Keycloak restart with new keys would. */
  forgetTokens(): void;
  /** When set, answers every admin call in place of the usual answer. */
  override: ((res: ServerResponse) => void) | undefined;
  close(): Promise<void>;
}

const read = async (req: IncomingMessage): Promise<string> => {
  let body = "";
  for await (const chunk of req) body += String(chunk);
  return body;
};

export async function startFakeKeycloak(): Promise<FakeKeycloak> {
  let valid = new Set<string>();
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  };
  const answer = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "", "http://keycloak");
    fake.calls.push(`${req.method} ${req.url}`);
    if (url.pathname === "/realms/setpiece/protocol/openid-connect/token") {
      const form = new URLSearchParams(await read(req));
      if (form.get("grant_type") !== "client_credentials" || form.get("client_id") !== "setpiece-people" || form.get("client_secret") !== SECRET) {
        return json(res, 401, { error: "unauthorized_client" });
      }
      fake.tokensIssued += 1;
      const token = `token-${fake.tokensIssued}`;
      valid.add(token);
      return json(res, 200, { access_token: token, expires_in: 300, token_type: "Bearer" });
    }
    if (!valid.has((req.headers.authorization ?? "").replace("Bearer ", ""))) return json(res, 401, { error: "HTTP 401 Unauthorized" });
    if (fake.override !== undefined) return fake.override(res);
    const [, orgId, person] = /^\/admin\/realms\/setpiece\/organizations(?:\/([^/]+)\/members(?:\/([^/]+))?)?$/.exec(url.pathname) ?? [];
    if (orgId === undefined) {
      const tenant = (url.searchParams.get("q") ?? "").replace("tenant_id:", "");
      return json(res, 200, fake.members.has(tenant) ? [{ id: `org-${tenant}`, name: "Org" }] : []);
    }
    const members = fake.members.get(orgId.replace("org-", "")) ?? [];
    if (person !== undefined) {
      const found = members.find((m) => m.id === person);
      return found === undefined ? json(res, 404, { error: "HTTP 404 Not Found" }) : json(res, 200, found);
    }
    // An exact search matches the whole of a username, email, first name or last name.
    const search = url.searchParams.get("exact") === "true" ? url.searchParams.get("search")?.toLowerCase() : undefined;
    if (search !== undefined) {
      return json(res, 200, members.filter((m) => [m.username, m.email, m.firstName, m.lastName].some((v) => v?.toLowerCase() === search)));
    }
    const first = Number(url.searchParams.get("first") ?? 0);
    return json(res, 200, members.slice(first, first + Number(url.searchParams.get("max") ?? 10)));
  };
  const server = createServer((req, res) => void answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const fake: FakeKeycloak = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    members: new Map([
      [
        TENANT_A,
        [
          { id: id(3), username: "carol", enabled: true },
          { id: id(1), username: "alice", enabled: true, firstName: "Alice", lastName: "Example", email: "alice@example.test" },
          { id: id(2), username: "left", enabled: false, firstName: "Left", lastName: "Leaver", email: "left@example.test" },
        ],
      ],
      [TENANT_B, [{ id: id(9), username: "zed", enabled: true, firstName: "Zed", lastName: "Other", email: "zed@example.test" }]],
      [TENANT_EMPTY, []],
    ]),
    calls: [],
    tokensIssued: 0,
    forgetTokens: () => {
      valid = new Set();
    },
    override: undefined,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
  return fake;
}
