// An in-memory stand-in for sample behind Kong, for as long as a browser cannot sign in and reach the
// real stack (gaps G1 and G2 in the front end requirements). It keeps the rules the real service
// keeps: versions and If-Match (412, 428), Idempotency-Key replays (422 on a changed body), 404 for
// what the person cannot see, 403 for what they may not change, and Problems with stable codes.

import type { Fetch } from "./api";

export const ME = "a3f1c2d4-5b6e-4f70-8a91-b2c3d4e5c09e";
export const OTHER = "b72e9a10-3c4d-4e5f-a6b7-c8d9e0f141d0";

/** Failures a tester can inject into the next call, as S5 and the gateway produce them. */
export type Fault = "none" | "401" | "409" | "429" | "500" | "503" | "504" | "unknown-tenant";

type Row = { id: string; name: string; version: number; owner: string; viewers: Set<string>; created: number };
type Stored = { body: string; status: number; response: unknown; etag?: string; location?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROBLEM_BASE = "https://outer-pale.github.io/set-piece-project/problems/";

function problem(status: number, code: string, retryable = false, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ type: PROBLEM_BASE + code, title: code, status, code, retryable, ...extra }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
}

function ok(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export type Mock = {
  fetch: Fetch;
  /** Fails the next call with this fault, then goes back to normal. */
  failNext(fault: Fault): void;
  /** Someone else renames the example, so the next change sent with the old ETag gets 412. */
  changeBehindYourBack(id: string): void;
};

export function createMock({ latencyMs = 150, uuid = () => crypto.randomUUID() } = {}): Mock {
  const rows = new Map<string, Row>();
  const replays = new Map<string, Stored>();
  let fault: Fault = "none";
  let clock = 0;

  function seed(name: string, owner: string, viewers: string[] = []) {
    const id = uuid();
    rows.set(id, { id, name, version: 1, owner, viewers: new Set(viewers), created: clock++ });
  }
  seed("First aid kit locations", ME);
  seed("Visitor parking map", OTHER, [ME]);
  seed("Onboarding checklist", ME);

  const show = (r: Row) => ({ id: r.id, name: r.name, version: r.version });
  const canRead = (r: Row) => r.owner === ME || r.viewers.has(ME);

  function checkName(body: { name?: unknown }): Response | undefined {
    const name = body.name;
    if (typeof name !== "string" || name.length < 1 || name.length > 200) {
      return problem(400, "validation-failed", false, {
        errors: [{ pointer: "/name", detail: "must be 1 to 200 characters" }],
      });
    }
  }

  // The checks a change makes, in the order sample makes them: visible, allowed, then the version.
  function change(id: string, headers: Headers): Row | Response {
    const r = rows.get(id);
    if (!r || !canRead(r)) return problem(404, "not-found");
    if (r.owner !== ME) return problem(403, "forbidden");
    const raw = headers.get("if-match");
    if (raw === null) return problem(428, "precondition-required");
    const m = /^"(\d{1,15})"$/.exec(raw);
    if (!m || Number(m[1]) !== r.version) return problem(412, "precondition-failed");
    return r;
  }

  function idempotent(headers: Headers, scope: string, body: string, run: () => Response): Promise<Response> | Response {
    const key = headers.get("idempotency-key");
    if (key === null) return problem(400, "idempotency-key-required");
    const k = `${scope}:${key}`;
    const before = replays.get(k);
    if (before) {
      if (before.body !== body) return problem(422, "idempotency-key-reused");
      const h: Record<string, string> = { "idempotent-replayed": "true" };
      if (before.etag) h.etag = before.etag;
      if (before.location) h.location = before.location;
      return ok(before.status, before.response, h);
    }
    const res = run();
    if (res.ok) {
      return res.clone().json().then((response) => {
        replays.set(k, {
          body,
          status: res.status,
          response,
          etag: res.headers.get("etag") ?? undefined,
          location: res.headers.get("location") ?? undefined,
        });
        return res;
      });
    }
    return res;
  }

  function route(method: string, path: string, headers: Headers, text: string): Promise<Response> | Response {
    const body = text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
    const parts = path.split("/").filter(Boolean).map(decodeURIComponent); // v1, examples, id?, viewers?, user?
    if (parts[0] !== "v1" || parts[1] !== "examples") return problem(404, "not-found");
    const id = parts[2];
    if (id !== undefined && !UUID.test(id)) return problem(400, "validation-failed", false, { errors: [{ pointer: "/id", detail: "must be a UUID" }] });

    if (parts.length === 2 && method === "GET") {
      const list = [...rows.values()].filter(canRead).sort((a, b) => b.created - a.created).slice(0, 50).map(show);
      return ok(200, list);
    }
    if (parts.length === 2 && method === "POST") {
      return idempotent(headers, "create", text, () => {
        const bad = checkName(body);
        if (bad) return bad;
        const row: Row = { id: uuid(), name: body.name as string, version: 1, owner: ME, viewers: new Set(), created: clock++ };
        rows.set(row.id, row);
        return ok(201, show(row), { etag: `"${row.version}"`, location: `/v1/examples/${row.id}` });
      });
    }
    if (id === undefined) return problem(404, "not-found");
    if (parts.length === 3 && method === "GET") {
      const r = rows.get(id);
      if (!r || !canRead(r)) return problem(404, "not-found");
      return ok(200, show(r), { etag: `"${r.version}"` });
    }
    if (parts.length === 3 && method === "PATCH") {
      const bad = checkName(body);
      if (bad) return bad;
      const r = change(id, headers);
      if (r instanceof Response) return r;
      r.name = body.name as string;
      r.version++;
      return ok(200, show(r), { etag: `"${r.version}"` });
    }
    if (parts.length === 3 && method === "DELETE") {
      const r = change(id, headers);
      if (r instanceof Response) return r;
      rows.delete(id);
      return ok(200, { id, version: r.version + 1 });
    }
    if (parts.length === 4 && parts[3] === "viewers" && method === "POST") {
      return idempotent(headers, `share:${id}`, text, () => {
        if (typeof body.user !== "string" || !UUID.test(body.user)) {
          return problem(400, "validation-failed", false, { errors: [{ pointer: "/user", detail: "must be a person id (UUID)" }] });
        }
        const r = change(id, headers);
        if (r instanceof Response) return r;
        r.viewers.add(body.user);
        r.version++;
        return ok(200, show(r), { etag: `"${r.version}"` });
      });
    }
    const user = parts[4];
    if (parts.length === 5 && parts[3] === "viewers" && user !== undefined && method === "DELETE") {
      return idempotent(headers, `unshare:${id}:${user}`, "", () => {
        const r = change(id, headers);
        if (r instanceof Response) return r;
        r.viewers.delete(user);
        r.version++;
        return ok(200, show(r), { etag: `"${r.version}"` });
      });
    }
    return problem(405, "method-not-allowed");
  }

  function injected(f: Fault): Response {
    switch (f) {
      case "401": return problem(401, "unauthenticated");
      case "409": return problem(409, "idempotency-in-progress", true);
      // Kong's rate limiter answers in its own shape, not a Problem.
      case "429": return new Response(JSON.stringify({ message: "API rate limit exceeded" }), { status: 429, headers: { "content-type": "application/json" } });
      case "500": return problem(500, "internal-error", false, { instance: "4bf92f3577b34da6a3ce929d0e0e4736" });
      case "503": return problem(503, "unavailable", true);
      case "504": return problem(504, "deadline-exceeded", true);
      default: return problem(403, "unknown_tenant");
    }
  }

  const fetch: Fetch = async (url, init) => {
    await new Promise((r) => setTimeout(r, latencyMs));
    const f = fault;
    fault = "none";
    if (f !== "none") return injected(f);
    const { pathname } = new URL(url, "http://mock");
    return route((init.method ?? "GET").toUpperCase(), pathname, new Headers(init.headers), typeof init.body === "string" ? init.body : "");
  };

  return {
    fetch,
    failNext: (f) => { fault = f; },
    changeBehindYourBack: (id) => {
      const r = rows.get(id);
      if (r) { r.name = `${r.name} (changed by someone else)`; r.version++; }
    },
  };
}
