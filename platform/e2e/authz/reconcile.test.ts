import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, person, psql, startStack, TENANT_A, within, type Stack } from "./harness.ts";

// Skeleton review M13, M15 (OP-396): the waived AUTHZ-05 race and A-2 leave the version store and OpenFGA disagreeing,
// and nothing noticed. permissions' reconcile command counts those relationships. Other authz files share this database
// and OpenFGA and may leave disagreements of their own (an apply that failed while OpenFGA was down), so this file checks
// only the relationship it makes.
describe("authz: reconcile counts where the store and OpenFGA disagree", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  type Line = { checked: number; mismatches: number; details: { object: string; relation: string; subject: string; stored: string; inOpenFga: boolean }[] };
  const run = (): { status: number | null; line: Line } => {
    const r = s.reconcile!();
    expect(r.status, `${r.stdout}\n${r.stderr}`).not.toBe(2);
    return { status: r.status, line: JSON.parse(r.stdout.trim().split("\n").at(-1) ?? "{}") as Line };
  };

  it("reconcile-finds-a-deleted-owner-tuple: agrees on a new owner, then reports it once OpenFGA loses the tuple", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const created = await s.create(anne);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };
    expect(await within(10_000, async () => (await s.read(anne, id)).status === 200)).toBe(true);
    const owner = { object: `sample_example:${id}`, relation: "owner", subject: `user:${anne.sub}` };
    const mine = (l: Line) => l.details.filter((d) => d.object === owner.object && d.subject === owner.subject);
    // The owner grant also travels as a permissions.grant.v1 command through the outbox, and permissions applies the
    // stored grant again when it handles that command. A delete before then is undone by that apply, so wait until
    // permissions' inbox holds the command: its inbox row commits only after the apply.
    const command = psql("sample", `select id from chassis_outbox where type = 'permissions.grant.v1' and payload->>'object' = '${owner.object}' and payload->>'relation' = 'owner'`);
    expect(command).not.toBe("");
    expect(await within(60_000, async () => psql("permissions", `select count(*) from chassis_inbox where id = '${command}'`) === "1")).toBe(true);

    const before = run();
    expect(before.line.checked).toBeGreaterThan(0);
    expect(mine(before.line)).toEqual([]);

    await s.deleteTuple!({ user: owner.subject, relation: owner.relation, object: owner.object });
    const after = run();
    expect(after.status).toBe(1);
    expect(mine(after.line)).toEqual([{ ...owner, tenant: TENANT_A.id, stored: "grant", inOpenFga: false }]);
  });
});
