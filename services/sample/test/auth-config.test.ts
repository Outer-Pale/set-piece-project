import { loadConfig } from "@outer-pale/chassis-core";
import { describe, expect, it } from "vitest";
import { Config } from "../src/config.ts";

const FILE = new URL("../config/config.yaml", import.meta.url).pathname;
// The store and model ids have no default (fga-init writes them to generated/fga.env), so every load here supplies them.
const FGA = { AUTHZ__STORE_ID: "store", AUTHZ__MODEL_ID: "model" };

describe("auth settings (where tokens are checked)", () => {
  it("default to edge-auth's issuer and key set with no override", () => {
    const { settings } = loadConfig({ schema: Config, file: FILE, env: FGA });
    expect(settings.auth.jwksUrl).toBe("http://edge-auth:8080/.well-known/jwks.json");
    expect(settings.auth.issuer).toBe("http://edge-auth:8080");
  });

  it("follow AUTH__JWKS_URL and AUTH__ISSUER when set", () => {
    const { settings } = loadConfig({
      schema: Config,
      file: FILE,
      env: { ...FGA, AUTH__JWKS_URL: "http://other:9/jwks.json", AUTH__ISSUER: "http://other:9" },
    });
    expect(settings.auth.jwksUrl).toBe("http://other:9/jwks.json");
    expect(settings.auth.issuer).toBe("http://other:9");
  });
});
