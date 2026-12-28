import type { GrantTrxExtras } from "@outer-pale/chassis-authz";
import type { ChassisLogger } from "@outer-pale/chassis-core";
import { SYSTEM_CONTEXT, type Db } from "@outer-pale/chassis-db";
import type { EventsTrx } from "@outer-pale/chassis-events";
import type { DB } from "./db-types.ts";
import { organisations } from "./db.ts";
import { organisationChanged } from "./events/organisation.ts";
import type { Keycloak } from "./keycloak.ts";

const KEYCLOAK_BUDGET_MS = 10_000;

/**
 * Makes the person the operator names (FIRST_ADMIN, a username) the first admin of their organisation, because only an
 * admin can make another (docs/designs/org-admin.md, "For release 3"). The service runs it at each start-up. It happens
 * once per organisation: the mark, the event and the grant are one transaction, and the mark stays, so a restart never
 * restores an admin who was removed, and another name set later does nothing. While nobody active has that name it changes
 * nothing, and the next start-up looks again.
 */
export async function makeFirstAdmin(
  { db, keycloak, logger }: { db: Db<DB>; keycloak: Pick<Keycloak, "memberNamed">; logger: Pick<ChassisLogger, "info" | "warn"> },
  tenants: readonly string[],
  setting: string,
): Promise<void> {
  const username = setting.trim();
  if (username === "") return;
  for (const tenant of tenants) {
    const context = () => Object.assign({ caller: { tenant } }, { [SYSTEM_CONTEXT]: { service: "people" } });
    const { version, first_admin_made: done } = await db.tx(context(), (trx) =>
      trx.selectFrom("organisations").select(["version", "first_admin_made"]).executeTakeFirstOrThrow(),
    );
    if (done) continue;
    const person = await keycloak.memberNamed(tenant, username, Date.now() + KEYCLOAK_BUDGET_MS);
    if (person?.enabled !== true) {
      logger.warn({ event: "people.first_admin_missing", tenant }, "nobody active in the organisation has the username in FIRST_ADMIN, so it has no first admin yet");
      continue;
    }
    // A version that moved meanwhile, as when another container does the same, fails here, and the retry reads the row again.
    await db.tx(context(), async (plain) => {
      const trx = plain as EventsTrx<DB> & GrantTrxExtras;
      const changed = await trx.change(organisations, tenant, Number(version), () => ({ first_admin_made: true, admins: [person.id] }));
      await trx.publish(changed, organisationChanged.type, { id: tenant, version: changed.version });
      await trx.grant(changed, { relation: "admin", user: `user:${person.id}` });
    });
    logger.info({ event: "people.first_admin_made", tenant, person: person.id }, "made the person in FIRST_ADMIN the organisation's first admin");
  }
}
