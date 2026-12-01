import { existsSync } from "node:fs";
import type { ChangeResult, Trx } from "@outer-pale/chassis-db";
import type { ConsumedMessage, EventsTrx } from "@outer-pale/chassis-events";
import { sql } from "kysely";
import Type from "typebox";

/**
 * Test-only fault switches (CONTEXT D-29). Everything here is off unless the setting `testing.faults` is true, and only the
 * chain test's Compose override sets it (TESTING__FAULTS). Writing `/tmp/faults-off` inside the container turns it off again
 * without a restart, so the chain test can let a poisoned record finish.
 */
export const TestingSettings = Type.Object({ faults: Type.Boolean({ default: false }) }, { default: {} });

/** The flag file that switches the faults off at run time. */
export const FAULTS_OFF_FLAG = "/tmp/faults-off";

let configured = false;

/** Called once at start-up with `config.settings.testing`. Without the call the faults stay off (the redrive wiring never calls it). */
export function configureFaults(settings: { faults: boolean }): void {
  configured = settings.faults;
}

/** True only when `testing.faults` is true and the flag file is absent. */
export function faultsActive(faults: boolean = configured, flagPath: string = FAULTS_OFF_FLAG): boolean {
  return faults && !existsSync(flagPath);
}

export type Fault = "fail" | "exit";

/** What an example name asks for: `fail:` makes the handler throw, `exit:` makes the process exit. */
export function handlerFault(name: string): Fault | undefined {
  if (name.startsWith("fail:")) return "fail";
  if (name.startsWith("exit:")) return "exit";
  return undefined;
}

/** The name an example event carries, or an empty string for an event that has none (deleted). */
function nameOf(data: unknown): string {
  const name = (data as { name?: unknown } | null)?.name;
  return typeof name === "string" ? name : "";
}

/**
 * Runs inside the record's transaction. With faults active it writes one `testing_effects` row for the record, so "no second
 * effect" is a count of rows per `ce_id`, then applies the fault the example's name asks for. With faults off it does nothing.
 */
export async function onHandled(trx: Trx, message: ConsumedMessage): Promise<void> {
  if (!faultsActive()) return;
  await sql`insert into testing_effects (tenant_id, ce_id, ce_type) values (current_setting('chassis.tenant_id'), ${message.envelope.id}, ${message.envelope.type})`.execute(trx);
  const fault = handlerFault(nameOf(message.data));
  if (fault === "fail") throw new Error("test-only fault: the handler failed on request");
  if (fault === "exit") process.exit(1);
}

/** POST calls this after the create: a name starting `undeclared:` publishes a type sample does not declare, which the chassis refuses. */
export async function undeclaredFault<T>(trx: EventsTrx<T>, created: ChangeResult, name: string): Promise<void> {
  if (!faultsActive() || !name.startsWith("undeclared:")) return;
  await trx.publish(created, "sample.example.bogus.v1", { name });
}
