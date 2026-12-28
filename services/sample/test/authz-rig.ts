import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import type { Authz } from "@outer-pale/chassis-authz";
import { createChassisLogger } from "@outer-pale/chassis-core";
import { startFakeOpenFga, type FakeOpenFga } from "@outer-pale/chassis-testing";
import { openAuthz } from "../src/authz.ts";

/** What src/authz/model.fga computes from each direct relation. The fake OpenFGA has no rewrites, so the stub writes these. */
const COMPUTED: Record<string, readonly string[]> = {
  owner: ["owner", "can_read", "can_change", "can_share"],
  viewer: ["viewer", "can_read"],
};

/** A fake OpenFGA, a stub edge-auth (service tokens), a stub permissions (grants and revokes) and a stub people, and the service's authz over them. */
export interface AuthzRig {
  readonly fake: FakeOpenFga;
  /** The bodies of the grants the stub permissions received, in order. */
  readonly grants: Record<string, unknown>[];
  /** The bodies of the revokes the stub permissions received, in order, failed ones included. */
  readonly revokes: Record<string, unknown>[];
  /** The status the stub permissions answers the next revokes with: 204 (the default) removes the tuples, anything else fails. */
  revokeStatus: number;
  /** The queries of the lists of grants the stub permissions was asked for, in order, failed ones included. */
  readonly lists: URLSearchParams[];
  /** What the stub permissions answers the next lists with: undefined (the default) is the grants it holds, by the page. */
  listAnswer: { status: number; body?: unknown } | undefined;
  /** The ids the stub people service calls no active colleague; everyone else is one. */
  readonly strangers: Set<string>;
  /** What the stub people service answers next: undefined (the default) goes by `strangers`. */
  peopleAnswer: { status: number; body?: unknown } | undefined;
  /** The paths the stub people service was asked for, in order, failed ones included. */
  readonly peopleAsked: string[];
  readonly authz: Authz;
  stop(): Promise<void>;
}

async function listen(handle: (method: string, path: string, body: unknown) => { status: number; body?: unknown }) {
  const sockets = new Set<Socket>();
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const out = handle(req.method ?? "", req.url ?? "", text === "" ? undefined : JSON.parse(text));
      res.writeHead(out.status, out.body === undefined ? {} : { "content-type": "application/json" });
      res.end(out.body === undefined ? undefined : JSON.stringify(out.body));
    });
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: async () => {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/**
 * Starts the rig and opens the service's authz over it, the way src/main.ts does with the loaded settings. A grant the stub
 * permissions receives is written into the fake, so a creator can read their example straight after creating it.
 */
export async function startAuthzRig(): Promise<AuthzRig> {
  const fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: "test-openfga-key" });
  const grants: Record<string, unknown>[] = [];
  const revokes: Record<string, unknown>[] = [];
  const lists: URLSearchParams[] = [];
  const strangers = new Set<string>();
  const peopleAsked: string[] = [];
  const state: { revokeStatus: number; listAnswer: AuthzRig["listAnswer"]; peopleAnswer: AuthzRig["peopleAnswer"] } = {
    revokeStatus: 204,
    listAnswer: undefined,
    peopleAnswer: undefined,
  };
  /** The grants in force, in the order GET /v1/grants gives them: by relation, then user. */
  const held = (object: string) =>
    grants
      .filter((g) => g.object === object)
      .filter((g) => !revokes.some((r) => r.object === object && r.relation === g.relation && r.user === g.user && Number(r.version) >= Number(g.version)))
      .map((g) => ({ relation: String(g.relation), user: String(g.user) }))
      .sort((a, b) => (`${a.relation} ${a.user}` < `${b.relation} ${b.user}` ? -1 : 1));
  /** One page of `all`, with a token when more follow. */
  const pageOf = (query: URLSearchParams, all: object[]) => {
    const from = Number(query.get("pageToken") ?? 0);
    const to = from + Number(query.get("pageSize") ?? 100);
    return { status: 200, body: { items: all.slice(from, to), ...(all.length > to ? { nextPageToken: String(to) } : {}) } };
  };
  const edgeAuth = await listen((method, path) =>
    method === "POST" && path === "/v1/service-tokens" ? { status: 200, body: { access_token: "stub-service-token", expires_in: 60 } } : { status: 404 },
  );
  const permissions = await listen((method, path, body) => {
    if (method === "GET" && path.startsWith("/v1/grants?")) {
      const query = new URLSearchParams(path.slice(path.indexOf("?")));
      lists.push(query);
      if (state.listAnswer !== undefined) return state.listAnswer;
      return pageOf(query, held(query.get("object") ?? ""));
    }
    if (method === "GET" && path.startsWith("/v1/grants/held?")) {
      const query = new URLSearchParams(path.slice(path.indexOf("?")));
      lists.push(query);
      if (state.listAnswer !== undefined) return state.listAnswer;
      const objects = [...new Set(grants.map((g) => String(g.object)))].filter((o) => o.startsWith(`${query.get("type")}:`)).sort();
      return pageOf(query, objects.filter((o) => held(o).some((g) => g.user === query.get("user") && g.relation === query.get("relation"))).map((object) => ({ object })));
    }
    const tuple = body as { user: string; relation: string; object: string };
    if (method === "POST" && path === "/v1/grants") {
      grants.push(body as Record<string, unknown>);
      for (const relation of COMPUTED[tuple.relation] ?? [tuple.relation]) fake.allow(tuple.user, relation, tuple.object);
      return { status: 204 };
    }
    if (method === "POST" && path === "/v1/revokes") {
      revokes.push(body as Record<string, unknown>);
      if (state.revokeStatus !== 204) return { status: state.revokeStatus, body: { code: "unavailable", retryable: true } };
      for (const relation of COMPUTED[tuple.relation] ?? [tuple.relation]) fake.revoke(tuple.user, relation, tuple.object);
      return { status: 204 };
    }
    return { status: 404 };
  });
  const people = await listen((_method, path) => {
    peopleAsked.push(path);
    const id = /^\/v1\/people\/([^/]+)\/active$/.exec(path)?.[1];
    if (id === undefined) return { status: 404 };
    return state.peopleAnswer ?? { status: 200, body: { active: !strangers.has(id) } };
  });
  const authz = openAuthz({
    settings: { url: fake.url, storeId: "store-test", modelId: "model-test" },
    permissionsUrl: permissions.url,
    peopleUrl: people.url,
    edgeAuthUrl: edgeAuth.url,
    key: "test-openfga-key",
    clientSecret: "test-client-secret",
    logger: createChassisLogger({ service: "sample", write: () => undefined }),
  });
  return {
    fake,
    grants,
    revokes,
    get revokeStatus() {
      return state.revokeStatus;
    },
    set revokeStatus(status: number) {
      state.revokeStatus = status;
    },
    lists,
    get listAnswer() {
      return state.listAnswer;
    },
    set listAnswer(answer: AuthzRig["listAnswer"]) {
      state.listAnswer = answer;
    },
    strangers,
    get peopleAnswer() {
      return state.peopleAnswer;
    },
    set peopleAnswer(answer: AuthzRig["peopleAnswer"]) {
      state.peopleAnswer = answer;
    },
    peopleAsked,
    authz,
    stop: async () => {
      await people.stop();
      await permissions.stop();
      await edgeAuth.stop();
      await fake.stop();
    },
  };
}
