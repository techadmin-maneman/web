// The tab bar and Me, as the technician reaches them: a tab by its name, and signing out from Me.

import type { Page } from "@playwright/test";
import * as techCopy from "../../apps/tech/src/content.ts";

/** A tab, by its name, in the bar at the foot of the top-level screens. */
export const tab = (page: Page, name: string) =>
  page.getByRole("navigation", { name: techCopy.tabs.label }).getByRole("link", { name, exact: true });

/** Me's Sign out: with nothing unsent it signs out at once, else it opens the question. */
export async function signOut(page: Page): Promise<void> {
  await tab(page, techCopy.tabs.me).click();
  await page.getByRole("button", { name: techCopy.me.signOut, exact: true }).click();
}

/** What has not reached us, from Me's Pending uploads. */
export async function openPending(page: Page): Promise<void> {
  await tab(page, techCopy.tabs.me).click();
  await page.getByRole("link", { name: new RegExp(`^${techCopy.me.pending}`) }).click();
}
