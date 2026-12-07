// How wide a page is drawn: the window's part that scrolls is its main part, so a page too wide shows there alone.

import type { Page } from "@playwright/test";

export const pageWidth = (page: Page) =>
  page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector("main")?.scrollWidth ?? 0));
