// JiT (plan 3.4): the turns that keep changes to one organisation's invites apart. A turn that leaks blocks every later invite,
// and one that ends too soon lets a retry email a second link.
import { OutboundDeadline } from "@outer-pale/chassis-core";
import { expect, it } from "vitest";
import { byDeadline, inTurn } from "../src/turns.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Waiting stops a little before a deadline, so this leaves a short wait. */
const soon = () => Date.now() + 400;
const later = () => Date.now() + 5_000;

it("jit-turns-no-overtaking: when a waiting change gives up, the one after it still waits for the email in flight", async () => {
  const ran: string[] = [];
  let finish = (): void => undefined;
  const email = new Promise<void>((resolve) => (finish = resolve));
  const first = inTurn("no-overtaking", soon(), (hold) => {
    ran.push("first");
    return byDeadline(hold(email), soon());
  });
  await expect(first).rejects.toBeInstanceOf(OutboundDeadline);
  const second = inTurn("no-overtaking", soon(), () => Promise.resolve(ran.push("second")));
  await expect(second).rejects.toBeInstanceOf(OutboundDeadline);

  const third = inTurn("no-overtaking", later(), () => Promise.resolve(ran.push("third")));
  await sleep(100);
  expect(ran).toEqual(["first"]);
  finish();
  await third;
  expect(ran).toEqual(["first", "third"]);
});

it("jit-turns-released: a change that fails, at once or after its request ended, lets the next one run, and holds up no other organisation", async () => {
  await expect(inTurn("released", later(), () => Promise.reject(new Error("refused")))).rejects.toThrow("refused");

  let fail = (): void => undefined;
  const email = new Promise<void>((_, reject) => (fail = () => reject(new Error("connection lost"))));
  await expect(inTurn("released", soon(), (hold) => byDeadline(hold(email), soon()))).rejects.toBeInstanceOf(OutboundDeadline);
  // The first organisation's email is still going.
  expect(await inTurn("another", later(), () => Promise.resolve("ran"))).toBe("ran");

  const next = inTurn("released", later(), () => Promise.resolve("ran"));
  fail();
  expect(await next).toBe("ran");
});
