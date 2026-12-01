import type { PlatformIndex } from "@outer-pale/chassis-core";

/** The OpenFGA type of an object `<type>:<id>`: everything before the first `:`. */
export function typeOf(object: string): string {
  const colon = object.indexOf(":");
  return colon < 0 ? object : object.slice(0, colon);
}

/**
 * Whether `caller` (a service name, from the token's `svc:<name>`) owns the type of `object` (D-20; AUTHZ-04; E08 R17).
 * An exact lookup in the generated `platform/index.json` `ownedTypes`: no prefix match, and a name that is not one of the
 * index's own keys (`__proto__`, `constructor`) owns nothing.
 */
export function ownsType(index: Pick<PlatformIndex, "ownedTypes">, caller: string, object: string): boolean {
  if (!Object.hasOwn(index.ownedTypes, caller)) return false;
  return index.ownedTypes[caller]?.includes(typeOf(object)) ?? false;
}

let current: Pick<PlatformIndex, "ownedTypes"> | undefined;

/** Sets the platform index the routes check ownership against (src/main.ts, from `service.start().platformIndex()`). */
export function usePlatformIndex(index: Pick<PlatformIndex, "ownedTypes">): void {
  current = index;
}

/** The platform index the routes use. Routes are declared before start-up, so they look it up when a request arrives. */
export function platformIndex(): Pick<PlatformIndex, "ownedTypes"> {
  if (current === undefined) throw new Error("the platform index is not loaded: call usePlatformIndex() before serving requests");
  return current;
}
