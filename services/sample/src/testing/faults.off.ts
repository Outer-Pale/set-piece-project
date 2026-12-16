import type { ChangeResult, Trx } from "@outer-pale/chassis-db";
import type { ConsumedMessage, EventsTrx } from "@outer-pale/chassis-events";
import Type from "typebox";

/**
 * The release image's stand-in for `faults.ts` (skeleton review L40). The Dockerfile copies this file over `faults.ts` in the
 * default (signed) target, so the fault switches don't ship; the `faults` target keeps the real file for the chain tests.
 * Same exports, no behaviour, and asking for faults stops the service instead of passing a test that never ran a fault.
 */
export const TestingSettings = Type.Object({ faults: Type.Boolean({ default: false }) }, { default: {} });

export function configureFaults(settings: { faults: boolean }): void {
  if (settings.faults) throw new Error("testing.faults is on, but this image has no fault switches: build the Dockerfile's faults target");
}

export const onHandled: (trx: Trx, message: ConsumedMessage) => Promise<void> = async () => {};

export const undeclaredFault: <T>(trx: EventsTrx<T>, created: ChangeResult, name: string) => Promise<void> = async () => {};

export const threeKindsFault: <T>(trx: EventsTrx<T>, created: ChangeResult, name: string) => Promise<void> = async () => {};
