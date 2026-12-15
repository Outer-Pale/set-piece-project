// A client for sample's contract (contracts/sample/openapi.yaml), following the platform rules in the
// front end requirements: If-Match on every change (FE-17), an Idempotency-Key on create, share and
// unshare that a retry reuses (FE-19), and every failure read as a Problem (FE-32).

export type Example = { id: string; name: string; version: number };

export type Problem = {
  status: number;
  code: string;
  retryable: boolean;
  title?: string;
  detail?: string;
  instance?: string;
  errors?: { pointer: string; detail: string }[];
};

export class ProblemError extends Error {
  constructor(readonly problem: Problem) {
    super(`${problem.status} ${problem.code}`);
  }
}

/** One request and its answer, as the Calls log shows it. */
export type Call = {
  method: string;
  path: string;
  sent: Record<string, string>;
  body?: unknown;
  status: number;
  got: Record<string, string>;
  response?: unknown;
  ms: number;
};

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type Result<T> = { data: T; etag: string | undefined };

/**
 * Codes are spelt two ways in the chassis today (gap G11: `not-found` and `not_found`), so the client
 * compares them with underscores turned into hyphens.
 */
export function normaliseCode(code: string): string {
  return code.replaceAll("_", "-");
}

// What a status means when the answer is not a Problem, as Kong's own 429 and 503 bodies are not.
const BY_STATUS: Record<number, { code: string; retryable: boolean }> = {
  401: { code: "unauthenticated", retryable: false },
  429: { code: "too-many-requests", retryable: true },
  502: { code: "unavailable", retryable: true },
  503: { code: "unavailable", retryable: true },
  504: { code: "deadline-exceeded", retryable: true },
};

async function readProblem(res: Response, body: unknown): Promise<Problem> {
  const p = body as Partial<Problem> | undefined;
  if (p && typeof p.code === "string") {
    return { ...p, status: res.status, code: normaliseCode(p.code), retryable: p.retryable === true } as Problem;
  }
  const known = BY_STATUS[res.status];
  return { status: res.status, code: known?.code ?? `http-${res.status}`, retryable: known?.retryable ?? false };
}

/** Shortens a bearer token so the Calls log never shows a whole one. */
function shown(headers: Record<string, string>): Record<string, string> {
  const out = { ...headers };
  if (out.Authorization) out.Authorization = `${out.Authorization.slice(0, 20)}…`;
  return out;
}

export type ClientOptions = {
  fetch: Fetch;
  base: string;
  token: () => string;
  onCall?: (call: Call) => void;
};

export function createClient({ fetch, base, token, onCall }: ClientOptions) {
  async function send<T>(
    method: string,
    path: string,
    opts: { body?: unknown; ifMatch?: string; key?: string } = {},
  ): Promise<Result<T>> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token()}` };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (opts.ifMatch !== undefined) headers["If-Match"] = opts.ifMatch;
    if (opts.key !== undefined) headers["Idempotency-Key"] = opts.key;
    const started = performance.now();
    const res = await fetch(base + path, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await res.text();
    let body: unknown;
    try {
      body = text === "" ? undefined : JSON.parse(text);
    } catch {
      body = text;
    }
    const got: Record<string, string> = {};
    for (const name of ["etag", "location", "content-type"]) {
      const v = res.headers.get(name);
      if (v !== null) got[name] = v;
    }
    onCall?.({
      method,
      path,
      sent: shown(headers),
      body: opts.body,
      status: res.status,
      got,
      response: body,
      ms: Math.round(performance.now() - started),
    });
    if (!res.ok) throw new ProblemError(await readProblem(res, body));
    return { data: body as T, etag: res.headers.get("etag") ?? undefined };
  }

  const one = (id: string) => `/v1/examples/${encodeURIComponent(id)}`;

  return {
    list: () => send<Example[]>("GET", "/v1/examples"),
    get: (id: string) => send<Example>("GET", one(id)),
    create: (name: string, key: string) => send<Example>("POST", "/v1/examples", { body: { name }, key }),
    rename: (id: string, name: string, etag: string) => send<Example>("PATCH", one(id), { body: { name }, ifMatch: etag }),
    remove: (id: string, etag: string) => send<{ id: string; version: number }>("DELETE", one(id), { ifMatch: etag }),
    share: (id: string, user: string, etag: string, key: string) =>
      send<Example>("POST", `${one(id)}/viewers`, { body: { user }, ifMatch: etag, key }),
    unshare: (id: string, user: string, etag: string, key: string) =>
      send<Example>("DELETE", `${one(id)}/viewers/${encodeURIComponent(user)}`, { ifMatch: etag, key }),
  };
}

export type Client = ReturnType<typeof createClient>;

/**
 * One Idempotency-Key per action until it is finished (FE-19). A retry of the same action, after a
 * timeout or a double click, gets the same key; once the action succeeds or fails for good, the next
 * attempt gets a fresh one.
 */
export class Keys {
  private readonly pending = new Map<string, string>();
  constructor(private readonly make: () => string = () => crypto.randomUUID()) {}
  for(action: string): string {
    let key = this.pending.get(action);
    if (key === undefined) {
      key = this.make();
      this.pending.set(action, key);
    }
    return key;
  }
  /** Ends the action: call it on success, and on a failure a retry cannot fix. */
  done(action: string): void {
    this.pending.delete(action);
  }
}

/** Runs an action with its key, keeping the key only while a retry could still help. */
export async function withKey<T>(keys: Keys, action: string, run: (key: string) => Promise<T>): Promise<T> {
  try {
    const out = await run(keys.for(action));
    keys.done(action);
    return out;
  } catch (e) {
    // A network failure or a retryable Problem keeps the key, so trying again is the same request.
    if (e instanceof ProblemError && !e.problem.retryable && e.problem.code !== "idempotency-in-progress") {
      keys.done(action);
    }
    throw e;
  }
}
