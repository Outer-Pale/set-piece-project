import { ProblemException, problem, type RouteDeclaration } from "@outer-pale/chassis-http";
import Type from "typebox";

// Test-only routes (REQ-3.13, REQ-4.15). They live in the `test` Docker target and the test entry, never in the real image.
const nothing = Type.Object({});

const base = {
  method: "GET",
  auth: "internal",
  callers: "person",
  idempotent: true,
  schema: { response: { 200: nothing } },
} as const;

/** Throws an unexpected error: a 500 Problem without detail and exactly one report. */
export const throwing: RouteDeclaration = {
  ...base,
  path: "/v1/fixtures/throw",
  handler: () => {
    throw new Error("fixture secret detail");
  },
};

/** Answers 403 as a Problem: no report. */
export const forbidden: RouteDeclaration = {
  ...base,
  path: "/v1/fixtures/forbidden",
  handler: () => {
    throw new ProblemException(problem("forbidden", 403));
  },
};

/** Answers 422 as a Problem: no report. */
export const unprocessable: RouteDeclaration = {
  ...base,
  path: "/v1/fixtures/unprocessable",
  handler: () => {
    throw new ProblemException(problem("unprocessable", 422));
  },
};

/** Takes 10 s to answer, for the drain and time-budget checks on the host. */
export const slow: RouteDeclaration = {
  ...base,
  path: "/v1/fixtures/slow",
  handler: async () => {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    return {};
  },
};

export const fixtureRoutes: RouteDeclaration[] = [throwing, forbidden, unprocessable, slow];
