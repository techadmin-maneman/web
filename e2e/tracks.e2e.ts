// The site's tracks of options, each on its own page, at every width that draws them and every text size (./tracks.ts).

import { comparison, norwood } from "../site/src/content/site/home.ts";
import { test } from "./support.ts";
import { trackHolds } from "./tracks.ts";

/** Wider than this a table stands in their place (site/src/islands/home/CompareToggle.module.css). */
const ON_A_PHONE = [320, 360, 390, 760];

const PLACES = [
  ["/", norwood.picker],
  ["/", comparison.title],
  ["/hair-patches", null],
  ["/hair-patches/essential", null],
] as const;

for (const [path, name] of PLACES)
  test(`the track on ${path}${name === null ? "" : `, ${name},`} holds its words`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "390", "the width is set here, so one project is enough");
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const track = page
      .getByRole("group", name === null ? {} : { name })
      .filter({ has: page.locator("button[aria-pressed]") });
    await trackHolds(track.first(), path, { widths: ON_A_PHONE });
  });
