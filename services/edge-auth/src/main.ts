import { defineService } from "@outer-pale/chassis-core";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { createRemoteJWKSet } from "jose";
import { authorizeConfig, Config } from "./config.ts";
import { loadClientSecrets, loadInputs } from "./inputs.ts";
import { SIGNING_KEY_PATH } from "./keys.ts";
import { createRoutes, routes } from "./routes/index.ts";

/** Test only: `--signing-key-path <file>`. There is no environment variable or setting for it (D-10, REQ-3.6). */
function signingKeyPathArg(argv: readonly string[]): string | undefined {
  const i = argv.indexOf("--signing-key-path");
  return i === -1 ? undefined : argv[i + 1];
}
const testKeyPath = signingKeyPathArg(process.argv);

const service = defineService({
  name: "edge-auth",
  config: {
    schema: Config,
    file: new URL("../config/config.yaml", import.meta.url).pathname,
    // Declared so the platform mounts it and start-up refuses a missing file; a test run reads its own file instead.
    secrets: testKeyPath === undefined ? ["edge_auth_signing_key"] : [],
  },
  http: { routes: routeMeta(routes) },
});

const { config, logger } = await service.start();
const { settings } = config;

// Every fault in the key, the tenant list and the client table is listed, then the process stops (REQ-5.1).
const loaded = await loadInputs({
  signingKeyPath: testKeyPath ?? SIGNING_KEY_PATH,
  tenantsFile: settings.tenantsFile,
  clientsFile: settings.clientsFile,
});
if (!loaded.ok) {
  for (const line of loaded.errors) process.stdout.write(`${line}\n`);
  process.exit(1);
}
const { signingKey, tenants, clients } = loaded.inputs;
const clientSecrets = loadClientSecrets(settings.clientSecretsDir, clients);
if ("errors" in clientSecrets) {
  for (const line of clientSecrets.errors) process.stdout.write(`${line}\n`);
  process.exit(1);
}

const app = await http({
  routes: createRoutes({
    publicJwk: signingKey.publicJwk,
    clientSecrets: clientSecrets.secrets,
    deps: {
      keycloakJwks: createRemoteJWKSet(new URL(settings.keycloakJwksUrl), { timeoutDuration: 1500 }),
      clients,
      tenants,
      signer: signingKey.signer,
      clock: () => Date.now(),
      cfg: authorizeConfig({
        keycloakIssuer: settings.keycloakIssuer,
        edgeClientId: settings.edgeClientId,
        keycloakAlgs: settings.keycloakAlgs,
        edgeIssuer: settings.edgeAuthIssuer,
      }),
    },
  }),
  logger,
  auth: { audience: "edge-auth", ...settings.auth },
});
await app.listen({ port: 8080, host: "0.0.0.0" });
