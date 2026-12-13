// The site's built pages, and each screen of its flows that opens as a ?state= preview, for the tests that hold every
// one of them to the redesign's look (./site-look.e2e.ts) and sizes (./site-sizes.e2e.ts).

import type { Page } from "@playwright/test";
import * as siteCopy from "../site/src/content/site.ts";
import { visit } from "./support.ts";

/** The pages whose islands wait to be scrolled to, as the teaser's slider does, or for a phone, as the toggles do. */
const SCROLLED_TO = [
  "/",
  "/areas/gurgaon",
  "/areas/noida",
  "/hair-patches",
  "/hair-patches/essential",
  "/hair-patches/active",
  "/hair-patches/natural",
  "/hair-patches/celebrity",
];

/** Opens a page, and waits for its islands unless they wait to be scrolled to: a ?state= screen shows as one wakes. */
export async function openScreen(page: Page, path: string): Promise<void> {
  if (SCROLLED_TO.includes(path)) await page.goto(path);
  else await visit(page, path);
}

export const PAGES = [
  "/",
  "/areas/gurgaon",
  "/areas/noida",
  "/hair-patches",
  "/hair-patches/essential",
  "/hair-patches/active",
  "/hair-patches/natural",
  "/hair-patches/celebrity",
  "/try",
  "/book",
  "/privacy",
  siteCopy.NOTICES_PATH,
  "/terms",
  "/aftercare",
  "/offer-terms",
  "/stop",
  "/pay",
  "/pay-again",
  "/guides",
  "/guides/what-is-a-hair-patch",
  "/areas",
  "/r/RM4K7P",
  "/no-such-page",
];

/**
 * Every page, /stop as a link opens it, and each screen of the flows that opens as a ?state= preview
 * (site/src/islands/invite/preview.ts, site/src/islands/tryon/machine.ts). /book's area and address steps have none,
 * and are reached by the booking's own tests.
 */
export const SCREENS = [
  ...PAGES,
  "/stop#a-token",
  "/book?state=served",
  "/book?state=unserved",
  "/book?state=booked",
  "/book?state=questions",
  "/book?state=answered",
  "/book?state=requested",
  "/book?state=expired",
  "/book?state=listed",
  "/try?state=looks",
  "/try?state=gate",
  "/try?state=sent",
  "/try?state=sent&kind=returning",
  "/try?state=error",
  "/try?state=error&kind=unavailable",
];
