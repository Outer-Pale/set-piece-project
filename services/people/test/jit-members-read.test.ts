// JiT (plan 2.3): reading the members takes several calls to Keycloak. A change or a fault between two of them must not
// show a person twice, and must never pass off part of the organisation as all of it.
import type { ServerResponse } from "node:http";
import { afterEach, beforeEach, expect, it } from "vitest";
import { startPeople } from "./fixtures/app.ts";
import { id, type Member, TENANT_A } from "./fixtures/keycloak.ts";

let s: Awaited<ReturnType<typeof startPeople>>;
beforeEach(async () => {
  s = await startPeople();
});
afterEach(() => s.close());

const json = (res: ServerResponse, status: number, body: unknown) =>
  void res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

/** Answers the organisation lookup itself, and leaves the reads of members to `members`. */
const onMembers = (members: (res: ServerResponse, first: number, max: number) => void) => {
  s.keycloak.override = (res) => {
    const url = new URL(res.req.url ?? "", "http://keycloak");
    if (!url.pathname.endsWith("/members")) return json(res, 200, [{ id: `org-${TENANT_A}` }]);
    members(res, Number(url.searchParams.get("first") ?? 0), Number(url.searchParams.get("max") ?? 10));
  };
};
const people = (count: number): Member[] => Array.from({ length: count }, (_, n) => ({ id: id(n + 1), username: `p${n + 1}`, enabled: true }));

it("jit-members-shift: someone joining between two reads does not list a colleague twice", async () => {
  let all: Member[] | undefined;
  onMembers((res, first, max) => {
    // Keycloak's own order is not by id: the person with the lowest id is the last of the first read.
    all ??= [...people(max + 200).slice(1, max), ...people(1), ...people(max + 200).slice(max)];
    json(res, 200, all.slice(first, first + max));
    // The newcomer sorts first, so everybody else moves down one place.
    if (first === 0) all = [{ id: id(900_000), username: "aaa", enabled: true }, ...all];
  });
  const { status, body } = await s.asPerson("/v1/people?pageSize=3");
  expect(status).toBe(200);
  expect(body["items"]).toEqual([{ id: id(1) }, { id: id(2) }, { id: id(3) }]);
});

it("jit-members-partial: a fault on a later read is a 503, not a short list", async () => {
  let failed = 0;
  onMembers((res, first, max) => {
    if (first === 0) return json(res, 200, people(max));
    failed += 1;
    json(res, 500, { error: "unknown_error" });
  });
  const answer = await s.asPerson("/v1/people?pageSize=500");
  expect(failed).toBeGreaterThan(0);
  expect(answer).toMatchObject({ status: 503, body: { code: "unavailable", retryable: true } });
  expect(answer.body).not.toHaveProperty("items");
});
