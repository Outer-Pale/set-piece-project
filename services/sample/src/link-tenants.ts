import type { GrantTrxExtras } from "@outer-pale/chassis-authz";
import { NotFoundError, SYSTEM_CONTEXT, VersionConflictError, type Db } from "@outer-pale/chassis-db";
import type { EventsTrx } from "@outer-pale/chassis-events";
import type { DB } from "./db-types.ts";
import { examples } from "./db.ts";
import { exampleChanged } from "./events/example.ts";

const PAGE = 100;

/**
 * Links every example that has no link yet to its organisation in OpenFGA (plan 2.5; docs/designs/org-admin.md, "What 2.5
 * writes") and returns how many it linked. The service runs it at each start-up: `createExample` links new examples itself,
 * so it finds only those an older release made. Each example is one transaction, made as the service itself: the row is
 * marked `tenant_linked` and moves up one version, its changed event is published, and the grant goes to permissions as a
 * command and directly after commit. An example someone changed or deleted meanwhile is left for the next page, which reads
 * it again.
 */
export async function linkTenants(db: Db<DB>, tenants: readonly string[]): Promise<number> {
  let linked = 0;
  for (const tenant of tenants) {
    const context = () => Object.assign({ caller: { tenant } }, { [SYSTEM_CONTEXT]: { service: "sample" } });
    for (;;) {
      const rows = await db.tx(context(), (trx) =>
        trx.selectFrom("examples").select(["id", "name", "version"]).where("tenant_linked", "=", false).orderBy("id").limit(PAGE).execute(),
      );
      if (rows.length === 0) break;
      for (const { id, name, version } of rows) {
        try {
          await db.tx(context(), async (plain) => {
            const trx = plain as EventsTrx<DB> & GrantTrxExtras;
            const changed = await trx.change(examples, id, Number(version), () => ({ tenant_linked: true }));
            await trx.publish(changed, exampleChanged.type, { id, name, version: changed.version });
            await trx.grant(changed, { relation: "tenant", user: `tenant:${tenant}` });
          });
          linked += 1;
        } catch (error) {
          if (!(error instanceof VersionConflictError || error instanceof NotFoundError)) throw error;
        }
      }
    }
  }
  return linked;
}
