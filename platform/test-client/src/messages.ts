import type { Problem } from "./api";

// The message a person sees, chosen by the Problem's code and never its detail (FE-32).
const MESSAGES: Record<string, string> = {
  "precondition-failed": "Someone else changed this example. Load the latest version, then apply your change again.",
  "precondition-required": "The client did not send the version it was changing. This is a client bug.",
  "idempotency-in-progress": "That request is still being handled. Wait a moment, then try again.",
  "idempotency-key-reused": "The client reused a request key for a different request. This is a client bug.",
  "idempotency-key-required": "The client did not send a request key. This is a client bug.",
  "not-found": "That example does not exist, or you cannot see it.",
  forbidden: "You are not allowed to do that to this example.",
  unauthenticated: "Your sign-in has expired. Sign in again.",
  "unknown-tenant": "Your account is not set up for this organisation. Ask an administrator to add you.",
  "reserved-tenant": "Your account is not set up for this organisation. Ask an administrator to add you.",
  unavailable: "A service is unavailable right now. Nothing was saved.",
  "service-unavailable": "A service is unavailable right now. Nothing was saved.",
  "deadline-exceeded": "That took too long. Trying again sends the same request, so nothing is done twice.",
  "network-error": "The request got no answer. Check the connection, then try again.",
  "too-many-requests": "Too many requests. Wait a few seconds, then try again.",
  "validation-failed": "Check the highlighted field.",
  "bad-request": "The server could not read that request. This is a client bug.",
};

export function messageFor(problem: Problem): string {
  if (problem.code === "internal-error") {
    return `Something failed on the server. Quote this reference if you report it: ${problem.instance ?? "none given"}.`;
  }
  return MESSAGES[problem.code] ?? `The request failed (${problem.status} ${problem.code}).`;
}
