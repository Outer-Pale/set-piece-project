import { OutboundDeadline } from "@outer-pale/chassis-core";

/** What is left of the time to answer once waiting stops, to end the transaction in. */
const MARGIN_MS = 250;

/** `promise`, or an `OutboundDeadline` when it hasn't settled shortly before `deadline` (epoch ms). It goes on either way. */
export async function byDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new OutboundDeadline("keycloak")), Math.max(0, deadline - MARGIN_MS - Date.now()));
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

const last = new Map<string, Promise<unknown>>();

/**
 * Runs `work` once every earlier `work` for the same `key` has ended, together with whatever it passed to `hold`. Keycloak
 * sends an invite's email before it stores the invite, so two sends at once email a link that never works, and one that
 * outlasts its request is still going when the admin tries again. Changes to people and admins count on it too, to keep one admin
 * (routes/members.ts). Kept in memory, because the platform runs one container
 * of each service (ADR 0003), so a restart forgets a send that is still going.
 */
export async function inTurn<T>(key: string, deadline: number, work: (hold: <P>(promise: Promise<P>) => Promise<P>) => Promise<T>): Promise<T> {
  const before = last.get(key) ?? Promise.resolve();
  let end = (): void => undefined;
  const done = new Promise<void>((resolve) => (end = resolve));
  const mine = before.then(() => done);
  last.set(key, mine);
  void mine.then(() => last.get(key) === mine && last.delete(key));
  const held: Promise<unknown>[] = [];
  try {
    await byDeadline(before, deadline);
    return await work((promise) => {
      held.push(promise);
      return promise;
    });
  } finally {
    void Promise.allSettled(held).then(() => end());
  }
}
