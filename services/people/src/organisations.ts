import { SYSTEM_CONTEXT, type Db } from "@outer-pale/chassis-db";
import type { EventsTrx } from "@outer-pale/chassis-events";
import type { DB } from "./db-types.ts";
import { organisations } from "./db.ts";
import { organisationCreated } from "./events/organisation.ts";

const UNIQUE_VIOLATION = "23505";

/**
 * Makes the row of every organisation that has none and returns how many it made. The service runs it at each start-up, so
 * a tenant added to deploy/tenants.yaml gets its row on the next deploy. Each row and its created event are one
 * transaction, made as the service itself. A row another container made meanwhile is left alone.
 */
export async function recordOrganisations(db: Db<DB>, tenants: readonly string[]): Promise<number> {
  let made = 0;
  for (const tenant of tenants) {
    const context = Object.assign({ caller: { tenant } }, { [SYSTEM_CONTEXT]: { service: "people" } });
    try {
      made += await db.tx(context, async (plain) => {
        const trx = plain as EventsTrx<DB>;
        if ((await trx.selectFrom("organisations").select("id").executeTakeFirst()) !== undefined) return 0;
        const created = await trx.create(organisations, { id: tenant });
        await trx.publish(created, organisationCreated.type, { id: tenant, version: created.version });
        return 1;
      });
    } catch (error) {
      if ((error as { code?: unknown }).code !== UNIQUE_VIOLATION) throw error;
    }
  }
  return made;
}
