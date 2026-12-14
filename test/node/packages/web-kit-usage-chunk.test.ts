// PostHog's three chunks, known by name wherever a build is weighed (packages/web-kit/usage-chunk.ts): the app's and
// the site's file names alike, and nothing else taken for them.

import { describe, expect, it } from "vitest";
import { USAGE_CHUNKS, usageChunkOf } from "../../../packages/web-kit/usage-chunk.ts";

describe("usageChunkOf", () => {
  it.each([
    ["assets/usage-library-ab12CD34.js", "usage-library"],
    ["/assets/usage-recorder-ab12CD34.js", "usage-recorder"],
    ["_astro/usage-library.DJnj4y--.js", "usage-library"],
    ["_astro/usage-first-view.Dg6flR5w.js", "usage-first-view"],
    [String.raw`C:\dist\_astro\usage-recorder.Dp0OCB9S.js`, "usage-recorder"],
  ])("knows %s as %s", (file, name) => {
    expect(usageChunkOf(file)?.name).toBe(name);
  });

  it.each(["assets/index-cd34.js", "assets/usage-library-ab12.css", "assets/my-usage-library-ab12.js", "usage.ts"])(
    "takes %s for none",
    (file) => {
      expect(usageChunkOf(file)).toBeNull();
    },
  );

  it("gives each chunk a budget in whole kilobytes", () => {
    for (const { budgetBytes } of USAGE_CHUNKS) expect(budgetBytes % 1024).toBe(0);
  });
});
