import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { calculateJwkThumbprint, exportJWK, importPKCS8 } from "jose";
import type { Signer } from "./types.ts";

/** Where the signing key is mounted (D-10, secret `edge_auth_signing_key`). Production reads only this path. */
export const SIGNING_KEY_PATH = "/run/secrets/chassis/edge_auth_signing_key";

/** The public half as served at the JWKS route (REQ-5.10). */
export interface PublicJwk {
  kty: "OKP";
  crv: "Ed25519";
  x: string;
  kid: string;
  alg: "EdDSA";
  use: "sig";
}

export interface SigningKey {
  signer: Signer;
  publicJwk: PublicJwk;
}

/**
 * Reads a PKCS#8 PEM Ed25519 private key. Any other key, or a file that cannot be read or parsed, is
 * refused with a message that names the path and never carries the file's content (T-02-55).
 * `kid` is the RFC 7638 thumbprint of the public key.
 */
export async function loadSigningKey(path: string): Promise<SigningKey> {
  let pem: string;
  try {
    pem = readFileSync(path, "utf8");
  } catch {
    throw new Error(`signing key: cannot read ${path}`);
  }
  let keyObject;
  try {
    keyObject = createPrivateKey(pem);
  } catch {
    throw new Error(`signing key: ${path} is not a PKCS#8 PEM private key`);
  }
  if (keyObject.asymmetricKeyType !== "ed25519") {
    throw new Error(`signing key: ${path} is a ${keyObject.asymmetricKeyType ?? "unknown"} key; only Ed25519 is accepted`);
  }
  const privateKey = await importPKCS8(pem, "EdDSA");
  const { x } = await exportJWK(createPublicKey(keyObject));
  if (x === undefined) throw new Error(`signing key: ${path} has no public part`);
  const kid = await calculateJwkThumbprint({ kty: "OKP", crv: "Ed25519", x });
  return {
    signer: { privateKey, kid },
    publicJwk: { kty: "OKP", crv: "Ed25519", x, kid, alg: "EdDSA", use: "sig" },
  };
}
