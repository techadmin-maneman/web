// A client's channel is the campaign link's that ops tagged them to, else the one their touches gave
// (docs/decisions/0421-one-campaign-link-a-person.md), and `clientChannelSql` (src/policy/channels.ts) reads it. The
// files below name the recorded channel itself, each for the reason given; any other reads `clientChannelSql`, so no
// figure or list leaves a tag out.

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sourceFiles = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((path) => `src/${path.replaceAll("\\", "/")}`)
  .filter((path) => path.endsWith(".ts"));

it("reads a client's recorded channel only where the recorded one is meant", () => {
  const naming = sourceFiles.filter((file) => /\battributed_channel\b/.test(readFileSync(file, "utf8")));
  expect(naming.sort()).toEqual(
    [
      // The rule itself, and the row types written from the migrations.
      "src/policy/channels.ts",
      "src/lib/rows.ts",
      // Kept from their touches, and shown beside the tag on their page.
      "src/domain/attribution/attribution.ts",
      "src/domain/attribution/backfill.ts",
      "src/routes/ops/attribution.ts",
      // A milestone keeps the channel recorded when it was reached; the figures put it under the tag's.
      "src/domain/attribution/conversion-upkeep.ts",
      "src/domain/attribution/conversions.ts",
      "src/domain/analytics/acquisition.ts",
      // What they told us, and whether to ask them, which a tag leaves alone.
      "src/policy/heard-from.ts",
      "src/domain/attribution/heard-from-task.ts",
      // Their own copy, which gives the tag's channel too.
      "src/domain/privacy/data-export.ts",
      "src/config/my-data-attribution.ts",
    ].sort(),
  );
});
