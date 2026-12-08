import type { Tenant } from "./types.ts";

export const NIL_TENANT = "00000000-0000-0000-0000-000000000000";

export type TenantResult = { ok: true; tenant: string } | { ok: false; reason: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Resolves the tenant from Keycloak's `organization` claim (REQ-5.8): an object with exactly one
 * alias whose `tenant_id` is a list of exactly one string, equal to the id `tenants.yaml` lists for
 * that alias, and not the reserved platform tenant.
 */
export function resolveTenant(organization: unknown, tenants: readonly Tenant[]): TenantResult {
  if (organization === undefined) return { ok: false, reason: "no_organization" };
  if (!isObject(organization)) return { ok: false, reason: "organization_shape" };
  const aliases = Object.keys(organization);
  if (aliases.length === 0) return { ok: false, reason: "no_organization" };
  if (aliases.length > 1) return { ok: false, reason: "many_organizations" };
  const alias = aliases[0] as string;
  const entry = organization[alias];
  if (!isObject(entry)) return { ok: false, reason: "organization_shape" };
  const ids = entry["tenant_id"];
  if (!Array.isArray(ids)) return { ok: false, reason: "tenant_id_shape" };
  if (ids.length !== 1) return { ok: false, reason: "tenant_id_count" };
  const id = ids[0];
  if (typeof id !== "string") return { ok: false, reason: "tenant_id_shape" };
  if (id === NIL_TENANT) return { ok: false, reason: "reserved_tenant" };
  const listed = tenants.find((t) => t.alias === alias);
  if (listed === undefined) return { ok: false, reason: "unknown_tenant" };
  if (listed.id !== id) return { ok: false, reason: "tenant_mismatch" };
  return { ok: true, tenant: listed.id };
}
