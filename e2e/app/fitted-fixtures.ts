// What the fitted client's browser tests share (fitted*.e2e.ts): the app's tabs, and a document opened.

import type { Locator, Page } from "@playwright/test";

/** A tab by its name, which a count may follow ("Visits, 2 open issues"), and never another tab whose count says it. */
export const tab = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("link", { name: new RegExp(`^${name}(,|$)`) });

/**
 * Taps a document and answers the name of the file the tab it opened was given. Headless Chromium has no PDF viewer,
 * so the tab saves the file rather than showing it; a phone shows it.
 */
export async function opensTheFile(page: Page, document: Locator): Promise<string> {
  const opened = page.waitForEvent("popup");
  await document.click();
  const tab = await opened;
  const saved = await tab.waitForEvent("download");
  await tab.close();
  return saved.suggestedFilename();
}
