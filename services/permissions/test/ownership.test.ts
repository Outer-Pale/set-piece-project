import { describe, expect, it } from "vitest";
import { ownsType } from "../src/ownership.ts";

// D-20, AUTHZ-04, E08 R17: a service writes relationships only on the types platform/index.json says it owns, by exact
// lookup of the token's svc:<name>.
const index = {
  ownedTypes: {
    sample: ["sample_example"],
    "sample-sink": ["sample_sink_item"],
  },
};

describe("ownership", () => {
  it("ownership-exact: sample owns sample_example, does not own sample_sink_item, nobody owns tenant", () => {
    expect(ownsType(index, "sample", "sample_example:3f0c")).toBe(true);
    expect(ownsType(index, "sample", "sample_sink_item:3f0c")).toBe(false);
    expect(ownsType(index, "sample-sink", "sample_example:3f0c")).toBe(false);
    // Exact, not a prefix: a longer or shorter type name is not owned.
    expect(ownsType(index, "sample", "sample_example_x:1")).toBe(false);
    expect(ownsType(index, "sample", "sample:1")).toBe(false);
    for (const caller of ["sample", "sample-sink", "permissions", "edge-auth"]) expect(ownsType(index, caller, "tenant:t-1")).toBe(false);
    // A caller that is not one of the index's own keys owns nothing.
    expect(ownsType(index, "__proto__", "sample_example:1")).toBe(false);
    expect(ownsType(index, "constructor", "sample_example:1")).toBe(false);
    expect(ownsType(index, "unknown", "sample_example:1")).toBe(false);
  });
});
