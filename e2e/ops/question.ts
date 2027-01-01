// The console's one question (packages/ui/QuestionDrawer.tsx), found by its title: the act's own button, at the foot of
// the drawer it is asked in.

import type { Locator, Page, Request } from "@playwright/test";
import { expect } from "../support.ts";

export const yesTo = (page: Page, { title, yes }: { readonly title: string; readonly yes: string }): Locator =>
  page.getByRole("group", { name: title, exact: true }).getByRole("button", { name: yes, exact: true });

/** The act's own button of the question standing now, whatever its title: the one beside No. */
export const yesNow = (page: Page): Locator => page.locator('[role="group"] [data-leaves] + button');

const noNow = (page: Page): Locator => page.locator('[role="group"] [data-leaves]');

/** Every write the page asks of the API from here on, in order. */
export function writes(page: Page): Request[] {
  const sent: Request[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" && new URL(request.url()).pathname.startsWith("/api/")) sent.push(request);
  });
  return sent;
}

/** Presses an act through its question, by its title: the press and a No send nothing, two taps on Yes send it once. */
export async function noThenYes(page: Page, act: Locator, title: string): Promise<Request[]> {
  const sent = writes(page);
  await act.click();
  await expect(page.getByRole("group", { name: title, exact: true })).toBeVisible();
  await noNow(page).click();
  await expect(yesNow(page)).toHaveCount(0);
  expect(sent).toEqual([]);
  await act.click();
  await yesNow(page).dblclick();
  await expect.poll(() => sent.length).toBe(1);
  return sent;
}
