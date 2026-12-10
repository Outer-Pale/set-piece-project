import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createChassisLogger } from "@outer-pale/chassis-core";
import { http } from "@outer-pale/chassis-http";
import { startTestJwks, TEST_ISSUER, type TestJwks } from "@outer-pale/chassis-testing";
import { createRemoteJWKSet } from "jose";
import { authorizeConfig } from "../../src/config.ts";
import { loadInputs } from "../../src/inputs.ts";
import { createRoutes } from "../../src/routes/index.ts";
import { clients, DEV_TENANT_ID, KEYCLOAK_ISSUER } from "./keycloak.ts";

/** Scratch space for key files and inputs: `.work/` at the repository root, which git ignores. Nothing goes under /run/secrets. */
const WORK = fileURLToPath(new URL("../../../../.work/edge-auth-test/", import.meta.url));

export const TENANTS_YAML = `tenants:\n  - alias: dev\n    id: ${DEV_TENANT_ID}\n    name: Development\n`;
export const CLIENTS_JSON = JSON.stringify(clients);

export interface Scratch {
  dir: string;
  keyPath: string;
  tenantsFile: string;
  clientsFile: string;
}

/** A fresh directory with a generated Ed25519 key and good inputs; pass `files` to replace any of them. */
export function scratch(files: Partial<{ key: string; tenants: string; clients: string }> = {}): Scratch {
  mkdirSync(WORK, { recursive: true });
  const dir = mkdtempSync(`${WORK}case-`);
  const key = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const s = { dir, keyPath: `${dir}/signing_key`, tenantsFile: `${dir}/tenants.yaml`, clientsFile: `${dir}/clients.json` };
  writeFileSync(s.keyPath, files.key ?? key);
  writeFileSync(s.tenantsFile, files.tenants ?? TENANTS_YAML);
  writeFileSync(s.clientsFile, files.clients ?? CLIENTS_JSON);
  return s;
}

export interface Running {
  url: string;
  keycloak: TestJwks;
  /** Every log line the service wrote. */
  lines: string[];
  close(): Promise<void>;
}

/** The real routes over real inputs on an ephemeral port, with a Keycloak-like key set. */
export async function startEdgeAuth(
  extra: { calls?: Record<string, string[]>; clientSecrets?: ReadonlyMap<string, string>; now?: () => number } = {},
): Promise<Running> {
  const keycloak = await startTestJwks({ alg: "RS256" });
  const s = scratch();
  const loaded = await loadInputs({ signingKeyPath: s.keyPath, tenantsFile: s.tenantsFile, clientsFile: s.clientsFile });
  if (!loaded.ok) throw new Error(loaded.errors.join("\n"));
  const { signingKey, tenants } = loaded.inputs;
  const table = extra.calls === undefined ? loaded.inputs.clients : { ...loaded.inputs.clients, calls: extra.calls };
  const lines: string[] = [];
  const app = await http({
    routes: createRoutes({
      publicJwk: signingKey.publicJwk,
      ...(extra.clientSecrets === undefined ? {} : { clientSecrets: extra.clientSecrets }),
      deps: {
        keycloakJwks: createRemoteJWKSet(new URL(keycloak.url)),
        clients: table,
        tenants,
        signer: signingKey.signer,
        clock: extra.now ?? (() => Date.now()),
        cfg: authorizeConfig({ keycloakIssuer: KEYCLOAK_ISSUER }),
      },
    }),
    logger: createChassisLogger({ service: "edge-auth", write: (line) => void lines.push(line) }),
    auth: { audience: "edge-auth", issuer: TEST_ISSUER, jwksUrl: keycloak.url },
  });
  const url = await app.listen({ port: 0, host: "127.0.0.1" });
  return { url, keycloak, lines, close: async () => { await app.close(); await keycloak.close(); } };
}
