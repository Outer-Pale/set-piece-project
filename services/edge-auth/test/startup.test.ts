import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { loadClientSecrets } from "../src/inputs.ts";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CLIENTS_JSON, scratch, TENANTS_YAML, type Scratch } from "./fixtures/app.ts";

const SERVICE_DIR = fileURLToPath(new URL("..", import.meta.url));
const NIL = "00000000-0000-0000-0000-000000000000";

/** Runs `src/main.ts` as a process, the way `pnpm start` does, with a test key and inputs from `.work/`. */
function run(s: Scratch, args: string[] = ["--signing-key-path", s.keyPath]): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, ["--import", "@outer-pale/chassis-core/register", "src/main.ts", ...args], {
    cwd: SERVICE_DIR,
    env: { ...process.env, TENANTS_FILE: s.tenantsFile, CLIENTS_FILE: s.clientsFile },
    encoding: "utf8",
    timeout: 30_000,
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe("start-up refuses bad inputs and lists every error", () => {
  it("an RSA signing key stops the process and names the key", () => {
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
    const s = scratch({ key: rsa });
    const r = run(s);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`signing key: ${s.keyPath} is a rsa key; only Ed25519 is accepted`);
  });

  it("a missing signing key file stops the process", () => {
    const s = scratch();
    const r = run(s, ["--signing-key-path", `${s.dir}/absent`]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`signing key: cannot read ${s.dir}/absent`);
  });

  it("without the test argument the key is the mounted secret, and its absence is an error", () => {
    const r = run(scratch(), []);
    expect(r.status).toBe(1);
    expect(r.out).toContain("secret edge_auth_signing_key: cannot read /run/secrets/chassis/edge_auth_signing_key");
  });

  it("a tenants.yaml with a duplicate alias and a nil UUID lists both errors", () => {
    const tenants = `tenants:\n  - alias: dev\n    id: ${NIL}\n    name: One\n  - alias: dev\n    id: 6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90\n    name: Two\n`;
    const s = scratch({ tenants });
    const r = run(s);
    expect(r.status).toBe(1);
    const listed = r.out.split("\n").filter((l) => l.startsWith(`${s.tenantsFile}: /tenants/`));
    expect(listed).toHaveLength(2);
    expect(listed.join("\n")).toContain("nil UUID");
    expect(listed.join("\n")).toContain('duplicate alias "dev"');
  });

  it("a clients.json with an unknown schemaVersion stops the process", () => {
    const s = scratch({ clients: JSON.stringify({ ...JSON.parse(CLIENTS_JSON), schemaVersion: 2 }) });
    const r = run(s);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`${s.clientsFile}: /schemaVersion`);
  });

  it("faults in the key, the tenants and the clients are listed together", () => {
    const s = scratch({ key: "not a key", tenants: "tenants: []\n", clients: "{" });
    const r = run(s);
    expect(r.status).toBe(1);
    expect(r.out).toContain("is not a PKCS#8 PEM private key");
    expect(r.out).toContain(`${s.tenantsFile}:`);
    expect(r.out).toContain(`${s.clientsFile}: not valid JSON`);
  });

  it("startup: clients.json with a calls part is accepted", async () => {
    const { loadInputs } = await import("../src/inputs.ts");
    const clients = JSON.stringify({ ...JSON.parse(CLIENTS_JSON), calls: { sample: ["permissions"] } });
    const s = scratch({ tenants: TENANTS_YAML, clients });
    const loaded = await loadInputs({ signingKeyPath: s.keyPath, tenantsFile: s.tenantsFile, clientsFile: s.clientsFile });
    expect(loaded.ok).toBe(true);
    const bad = scratch({ tenants: TENANTS_YAML, clients: JSON.stringify({ ...JSON.parse(CLIENTS_JSON), calls: { sample: ["Not A Name"] } }) });
    const refused = await loadInputs({ signingKeyPath: bad.keyPath, tenantsFile: bad.tenantsFile, clientsFile: bad.clientsFile });
    expect(refused.ok).toBe(false);
  });

  it("good inputs pass the loader (the control for the cases above)", async () => {
    const { loadInputs } = await import("../src/inputs.ts");
    const s = scratch({ tenants: TENANTS_YAML });
    const loaded = await loadInputs({ signingKeyPath: s.keyPath, tenantsFile: s.tenantsFile, clientsFile: s.clientsFile });
    expect(loaded.ok).toBe(true);
  });
});

describe("client secrets", () => {
  const dir = (files: Record<string, string>): string => {
    const d = scratch().dir;
    mkdirSync(`${d}/clients`);
    for (const [n, t] of Object.entries(files)) writeFileSync(`${d}/clients/${n}`, t);
    return `${d}/clients`;
  };
  const calls = { schemaVersion: 1, routes: {}, calls: { sample: ["permissions"] } };

  it("client-secrets-missing: a service in calls with no secret is listed", () => {
    const r = loadClientSecrets(dir({}), calls);
    expect(r).toEqual({ errors: [expect.stringContaining("client secret sample: missing")] });
  });
  it("client-secrets-newline: a secret file ending in a newline is refused", () => {
    const r = loadClientSecrets(dir({ sample: "abc\n" }), calls);
    expect(r).toEqual({ errors: ["client secret sample: ends with a newline"] });
  });
  it("client-secrets-ok: a good file is loaded, and no calls means no directory is needed", () => {
    const r = loadClientSecrets(dir({ sample: "abc" }), calls);
    expect("secrets" in r && r.secrets.get("sample")).toBe("abc");
    expect("secrets" in loadClientSecrets("/nonexistent/clients", { schemaVersion: 1, routes: {}, calls: {} })).toBe(true);
  });
});
