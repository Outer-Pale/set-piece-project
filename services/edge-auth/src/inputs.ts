import { readdirSync, readFileSync } from "node:fs";
import Type, { type TSchema } from "typebox";
import Value from "typebox/value";
import { parse } from "yaml";
import { loadSigningKey, type SigningKey } from "./keys.ts";
import type { Clients, Tenant } from "./types.ts";

const NIL_UUID = "00000000-0000-0000-0000-000000000000";

// The same rules as the generator's `platform/generate/tenants.ts`. A service imports no other
// source (ADR 0002), so the rules are written again here.
const TenantsSchema = Type.Object(
  {
    tenants: Type.Array(
      Type.Object(
        {
          alias: Type.String({ pattern: "^[a-z0-9][a-z0-9-]*$" }),
          id: Type.String({ format: "uuid" }),
          name: Type.String({ minLength: 1 }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1 },
    ),
  },
  { additionalProperties: false },
);

const ClientsSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    routes: Type.Record(
      Type.String({ pattern: "^(GET|POST|PUT|PATCH|DELETE) /" }),
      Type.Object(
        {
          callers: Type.Union([Type.Literal("person"), Type.Literal("service"), Type.Literal("both")]),
          service: Type.String({ pattern: "^[a-z][a-z0-9-]*$" }),
          timeoutMs: Type.Integer({ minimum: 1, maximum: 18000 }),
        },
        { additionalProperties: false },
      ),
    ),
    calls: Type.Optional(
      Type.Record(
        Type.String({ pattern: "^[a-z][a-z0-9-]*$" }),
        Type.Array(Type.String({ pattern: "^[a-z][a-z0-9-]*$" }), { uniqueItems: true }),
      ),
    ),
  },
  { additionalProperties: false },
);

const schemaErrors = (schema: TSchema, doc: unknown): string[] =>
  Value.Errors(schema, doc).map((e) => `${e.instancePath || "/"}: ${e.message}`);

/** Parses and validates `tenants.yaml`. Returns every error at once. */
export function parseTenants(text: string): { tenants: Tenant[] } | { errors: string[] } {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (e) {
    return { errors: [`not valid YAML: ${(e as Error).message}`] };
  }
  const errors = schemaErrors(TenantsSchema, doc);
  if (errors.length > 0) return { errors };
  const { tenants } = doc as { tenants: Tenant[] };
  const aliases = new Set<string>();
  const ids = new Set<string>();
  tenants.forEach((t, i) => {
    if (t.id === NIL_UUID) errors.push(`/tenants/${i}/id: the nil UUID is reserved for the platform tenant`);
    if (aliases.has(t.alias)) errors.push(`/tenants/${i}/alias: duplicate alias "${t.alias}"`);
    if (ids.has(t.id)) errors.push(`/tenants/${i}/id: duplicate id "${t.id}"`);
    aliases.add(t.alias);
    ids.add(t.id);
  });
  return errors.length > 0 ? { errors } : { tenants };
}

/** Parses and validates `clients.json` (`schemaVersion` 1). Returns every error at once. */
export function parseClients(text: string): Clients | { errors: string[] } {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return { errors: [`not valid JSON: ${(e as Error).message}`] };
  }
  const errors = schemaErrors(ClientsSchema, doc);
  return errors.length > 0 ? { errors } : (doc as Clients);
}

export interface InputPaths {
  signingKeyPath: string;
  tenantsFile: string;
  clientsFile: string;
}

export interface Inputs {
  signingKey: SigningKey;
  tenants: Tenant[];
  clients: Clients;
}

const read = (path: string): string | { errors: string[] } => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return { errors: [`cannot read ${path}`] };
  }
};

/**
 * Loads the signing key, `tenants.yaml` and `clients.json` for start-up. Every fault in every input
 * is returned together, each line starting with the input it came from (REQ-5.1, REQ-5.10).
 */
export async function loadInputs(paths: InputPaths): Promise<{ ok: true; inputs: Inputs } | { ok: false; errors: string[] }> {
  const errors: string[] = [];
  const tag = (name: string, list: string[]): void => void errors.push(...list.map((e) => `${name}: ${e}`));

  let signingKey: SigningKey | undefined;
  try {
    signingKey = await loadSigningKey(paths.signingKeyPath);
  } catch (e) {
    errors.push((e as Error).message);
  }

  const tenantsText = read(paths.tenantsFile);
  let tenants: Tenant[] | undefined;
  if (typeof tenantsText === "string") {
    const parsed = parseTenants(tenantsText);
    if ("errors" in parsed) tag(paths.tenantsFile, parsed.errors);
    else tenants = parsed.tenants;
  } else tag("tenants", tenantsText.errors);

  const clientsText = read(paths.clientsFile);
  let clients: Clients | undefined;
  if (typeof clientsText === "string") {
    const parsed = parseClients(clientsText);
    if ("errors" in parsed) tag(paths.clientsFile, parsed.errors);
    else clients = parsed;
  } else tag("clients", clientsText.errors);

  if (errors.length > 0 || signingKey === undefined || tenants === undefined || clients === undefined) {
    return { ok: false, errors };
  }
  return { ok: true, inputs: { signingKey, tenants, clients } };
}

/**
 * Reads every file of the client-secrets directory into a map from service name to secret (D-28).
 * A file ending in a newline is refused. Start-up also refuses a service named in the `calls` part
 * that has no secret; every fault is listed. A missing directory is fine when nothing calls anything.
 */
export function loadClientSecrets(dir: string, clients: Clients): { secrets: Map<string, string> } | { errors: string[] } {
  const errors: string[] = [];
  const secrets = new Map<string, string>();
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    // reported below, only if some service needs a secret
  }
  for (const name of names) {
    const text = readFileSync(`${dir}/${name}`, "utf8");
    if (text.endsWith("\n")) errors.push(`client secret ${name}: ends with a newline`);
    else if (text.length === 0) errors.push(`client secret ${name}: is empty`);
    else secrets.set(name, text);
  }
  const missing = Object.keys(clients.calls ?? {}).filter((s) => !secrets.has(s) && !errors.some((e) => e.startsWith(`client secret ${s}:`)));
  for (const s of missing) errors.push(`client secret ${s}: missing in ${dir}`);
  return errors.length > 0 ? { errors } : { secrets };
}
