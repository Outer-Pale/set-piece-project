import { useEffect, useMemo, useRef, useState } from "react";
import { type Call, type Example, Keys, ProblemError, type Problem, createClient, withKey } from "./api";
import { messageFor } from "./messages";
import { type Fault, ME, createMock } from "./mock";

// The test client: an unstyled skeleton over sample. Sign-in is mocked (gap G1, Harry 15 Dec 2026), so
// every call goes to the in-memory mock in mock.ts with a stand-in token.

type Open = { example: Example; etag: string };
type Failure = { problem: Problem; retry?: () => void };

const FAULTS: Fault[] = ["none", "401", "409", "429", "500", "503", "504", "unknown-tenant"];

export function App() {
  const mock = useMemo(() => createMock(), []);
  const keys = useMemo(() => new Keys(), []);
  const [calls, setCalls] = useState<Call[]>([]);
  const client = useMemo(
    () => createClient({
        fetch: mock.fetch,
        base: "",
        token: () => "mock-access-token",
        onCall: (c) => {
          setCalls((cs) => [c, ...cs].slice(0, 30));
          // A fault applies to one call; the selector goes back to none once it has been used.
          setFault("none");
        },
      }),
    [mock],
  );

  const [examples, setExamples] = useState<Example[] | undefined>();
  const [open, setOpen] = useState<Open | undefined>();
  const [failure, setFailure] = useState<Failure | undefined>();
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const [rename, setRename] = useState("");
  const [person, setPerson] = useState("");
  const [shares, setShares] = useState<Record<string, string[]>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [fault, setFault] = useState<Fault>("none");
  const firstLoad = useRef(false);

  // Runs one action: busy while in flight, so a button cannot fire twice (FE-39), and a Problem shown by code.
  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setFailure(undefined);
    try {
      await action();
    } catch (e) {
      // No answer at all (network down, Kong unreachable, CORS) is retryable: the kept key makes the retry the same request.
      const problem: Problem = e instanceof ProblemError ? e.problem : { status: 0, code: "network-error", retryable: true };
      setFailure({ problem, retry: problem.retryable ? () => void run(action) : undefined });
    } finally {
      setBusy(false);
    }
  }

  const loadList = () => run(async () => setExamples((await client.list()).data));

  const openExample = (id: string) =>
    run(async () => {
      const { data, etag } = await client.get(id);
      setOpen({ example: data, etag: etag! });
      setRename(data.name);
      setConfirmDelete(false);
    });

  useEffect(() => {
    if (firstLoad.current) return;
    firstLoad.current = true;
    void loadList();
  });

  function armFault(f: Fault) {
    setFault(f);
    mock.failNext(f);
  }

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    void run(async () => {
      const { data, etag } = await withKey(keys, `create:${name}`, (key) => client.create(name, key));
      setNewName("");
      setOpen({ example: data, etag: etag! });
      setRename(data.name);
      setExamples((xs) => [data, ...(xs ?? [])]);
    });
  };

  const saveName = (e: React.FormEvent) => {
    e.preventDefault();
    if (!open) return;
    void run(async () => {
      const { data, etag } = await client.rename(open.example.id, rename.trim(), open.etag);
      setOpen({ example: data, etag: etag! });
      setExamples((xs) => xs?.map((x) => (x.id === data.id ? data : x)));
    });
  };

  const share = (e: React.FormEvent) => {
    e.preventDefault();
    if (!open) return;
    const { id } = open.example;
    const user = person.trim();
    void run(async () => {
      const { data, etag } = await withKey(keys, `share:${id}:${user}`, (key) => client.share(id, user, open.etag, key));
      setOpen({ example: data, etag: etag! });
      setShares((s) => ({ ...s, [id]: [...new Set([...(s[id] ?? []), user])] }));
      setPerson("");
    });
  };

  const unshare = (user: string) => {
    if (!open) return;
    const { id } = open.example;
    void run(async () => {
      const { data, etag } = await withKey(keys, `unshare:${id}:${user}`, (key) => client.unshare(id, user, open.etag, key));
      setOpen({ example: data, etag: etag! });
      setShares((s) => ({ ...s, [id]: (s[id] ?? []).filter((u) => u !== user) }));
    });
  };

  const remove = () => {
    if (!open) return;
    void run(async () => {
      await client.remove(open.example.id, open.etag);
      setExamples((xs) => xs?.filter((x) => x.id !== open.example.id));
      setOpen(undefined);
    });
  };

  const field = (pointer: string) => failure?.problem.errors?.find((x) => x.pointer === pointer)?.detail;
  const conflict = failure?.problem.code === "precondition-failed";

  return (
    <>
      <header>
        <strong>Setpiece test client</strong> · Signed in as <code>{ME}</code> (mock sign-in) ·{" "}
        <button type="button" disabled title="Sign-in is mocked until the session option is decided">
          Sign out
        </button>
      </header>

      <p>
        <label>
          Fail the next call with{" "}
          <select value={fault} onChange={(e) => armFault(e.target.value as Fault)}>
            {FAULTS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>{" "}
        {open && (
          <button type="button" onClick={() => mock.changeBehindYourBack(open.example.id)}>
            Have someone else change this example
          </button>
        )}
      </p>

      {failure && (
        <div role="alert">
          <p>{messageFor(failure.problem)}</p>
          {conflict && open && (
            <button type="button" onClick={() => void openExample(open.example.id).then(() => setRename(rename))}>
              Load the latest version and keep my edit
            </button>
          )}{" "}
          {failure.retry && (
            <button type="button" disabled={busy} onClick={failure.retry}>
              Try again
            </button>
          )}
        </div>
      )}

      <main>
        <section aria-labelledby="examples">
          <h2 id="examples">Examples</h2>
          <form onSubmit={create}>
            <label>
              New example name{" "}
              <input value={newName} onChange={(e) => setNewName(e.target.value)} minLength={1} maxLength={200} required />
            </label>{" "}
            <button disabled={busy}>Create</button>
          </form>
          {examples === undefined ? (
            <p>Loading…</p>
          ) : examples.length === 0 ? (
            <p>No examples yet. Create one to start testing.</p>
          ) : (
            <ul>
              {examples.map((x) => (
                <li key={x.id}>
                  <button type="button" disabled={busy} aria-current={open?.example.id === x.id} onClick={() => void openExample(x.id)}>
                    {x.name}
                  </button>{" "}
                  version {x.version}
                </li>
              ))}
            </ul>
          )}
          {examples?.length === 50 && <p>Showing the first 50. The list has no paging yet.</p>}
        </section>

        {open && (
          <section aria-labelledby="example">
            <h2 id="example">{open.example.name}</h2>
            <p>
              Version {open.example.version} · <code>{open.example.id}</code>
            </p>

            <form onSubmit={saveName}>
              <label>
                Name <input value={rename} onChange={(e) => setRename(e.target.value)} maxLength={200} aria-invalid={Boolean(field("/name"))} />
              </label>{" "}
              <button disabled={busy}>Save name</button>
              {field("/name") && <p>{field("/name")}</p>}
            </form>

            <h3>Shared with</h3>
            <p>Only shares made in this session show here: no route lists them yet.</p>
            <ul>
              {(shares[open.example.id] ?? []).map((u) => (
                <li key={u}>
                  <code>{u}</code> viewer{" "}
                  <button type="button" disabled={busy} onClick={() => unshare(u)}>
                    Stop sharing
                  </button>
                </li>
              ))}
            </ul>
            <form onSubmit={share}>
              <label>
                Person id <input value={person} onChange={(e) => setPerson(e.target.value)} required aria-invalid={Boolean(field("/user"))} />
              </label>{" "}
              <button disabled={busy}>Share as viewer</button>
              {field("/user") && <p>{field("/user")}</p>}
            </form>

            <p>
              {confirmDelete ? (
                <>
                  <button type="button" disabled={busy} onClick={remove}>
                    Delete for everyone
                  </button>{" "}
                  <button type="button" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>
                  Delete example
                </button>
              )}
            </p>
          </section>
        )}

        <section aria-labelledby="calls">
          <h2 id="calls">Calls</h2>
          <ol>
            {calls.map((c, i) => (
              <li key={calls.length - i}>
                <details open={i === 0}>
                  <summary>
                    {c.method} {c.path} → {c.status} in {c.ms} ms
                  </summary>
                  <pre>
                    {Object.entries(c.sent).map(([k, v]) => `${k}: ${v}\n`)}
                    {c.body !== undefined && `${JSON.stringify(c.body)}\n`}
                    {"\n"}
                    {Object.entries(c.got).map(([k, v]) => `${k}: ${v}\n`)}
                    {c.response !== undefined && JSON.stringify(c.response)}
                  </pre>
                </details>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </>
  );
}
