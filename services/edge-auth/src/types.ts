import type { JWTVerifyGetKey, SignJWT } from "jose";
import type { Problem } from "@outer-pale/chassis-http";

/** One entry of `deploy/tenants.yaml`. */
export interface Tenant {
  alias: string;
  id: string;
  name?: string;
}

/** One entry of `edge-auth/clients.json`, keyed by route: where the request goes and who may call. */
export interface ClientRoute {
  callers: "person" | "service" | "both";
  service: string;
  timeoutMs: number;
}

export interface Clients {
  routes: Record<string, ClientRoute>;
  /** Per calling service, the audiences it may ask service tokens for (05-20 enforces it). */
  calls?: Record<string, string[]>;
  schemaVersion: number;
}

/** What `POST /v1/authorize` is given (REQ-5.6). Only `route` selects anything. */
export interface AuthorizeInput {
  authorization: string | undefined;
  route: string;
  method: string;
  path: string;
}

/** The settings `authorize` needs; see `authorizeConfig` for the defaults. */
export interface AuthorizeConfig {
  /** The exact `iss` of Keycloak's access tokens: the realm's public URL (design-checkpoint 4.12). */
  keycloakIssuer: string;
  /** The Keycloak client id that must be in `aud`. */
  edgeClientId: string;
  /** The algorithms accepted for Keycloak tokens (A4). */
  keycloakAlgs: string[];
  /** The `iss` of the internal tokens edge-auth mints (D-06). */
  edgeIssuer: string;
}

/** The key that signs internal tokens. `kid` is the RFC 7638 thumbprint of its public key. */
export interface Signer {
  privateKey: Parameters<SignJWT["sign"]>[0];
  kid: string;
}

export interface Deps {
  keycloakJwks: JWTVerifyGetKey;
  clients: Clients;
  tenants: readonly Tenant[];
  signer: Signer;
  /** The current time in milliseconds. */
  clock: () => number;
  cfg: AuthorizeConfig;
}

export interface Ok {
  internalToken: string;
  correlationId: string;
  budgetMs: number;
}

export interface Refusal {
  status: number;
  problem: Problem;
}

export type AuthorizeResult = ({ ok: true } & Ok) | ({ ok: false } & Refusal);

/** What `POST /v1/service-tokens` is given: the Basic header, the body, and the caller's address. */
export interface ServiceTokenInput {
  authorization: string | undefined;
  audience: string;
  tenant: string;
  remote: string;
}

/** Counts failed attempts per source (RESEARCH Pitfall 12). */
export interface Throttle {
  /** Seconds to wait when the source is over the limit, else 0. */
  retryAfter(remote: string, nowMs: number): number;
  fail(remote: string, nowMs: number): void;
}

export interface ServiceTokenDeps extends Deps {
  /** Service name to client secret, loaded at start-up. */
  clientSecrets: ReadonlyMap<string, string>;
  throttle: Throttle;
}

export type ServiceTokenResult =
  | { ok: true; token: string; expiresIn: number; claims: { jti: string; sub: string } }
  | ({ ok: false } & Refusal & { retryAfterS?: number });
