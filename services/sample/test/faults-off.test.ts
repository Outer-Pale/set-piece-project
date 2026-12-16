import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as real from "../src/testing/faults.ts";
import * as off from "../src/testing/faults.off.ts";

// Skeleton review L40: the signed image ships faults.off.ts as faults.ts, so it must stand in for every export the app uses.
describe("faults.off (the release image's faults.ts)", () => {
  it("exports what src/ imports from faults.ts", () => {
    for (const name of ["TestingSettings", "configureFaults", "onHandled", "undeclaredFault", "threeKindsFault"]) {
      expect(typeof (off as Record<string, unknown>)[name], name).toBe(typeof (real as Record<string, unknown>)[name]);
    }
  });
  it("refuses to start with testing.faults on, and does nothing with it off", async () => {
    expect(() => off.configureFaults({ faults: true })).toThrow(/no fault switches/);
    expect(() => off.configureFaults({ faults: false })).not.toThrow();
    await expect(off.onHandled({} as never, {} as never)).resolves.toBeUndefined();
  });
  it("the Dockerfile's default target ships /out, where faults.off.ts replaced faults.ts", () => {
    const dockerfile = readFileSync(fileURLToPath(new URL("../Dockerfile", import.meta.url)), "utf8");
    expect(dockerfile).toContain("mv /out/src/testing/faults.off.ts /out/src/testing/faults.ts");
    const last = dockerfile.slice(dockerfile.lastIndexOf("\nFROM "));
    expect(last).toMatch(/^\nFROM runtime\n/);
    expect(last).toContain("COPY --from=build /out/ /app/");
    expect(last).not.toContain("out-faults");
  });
});
