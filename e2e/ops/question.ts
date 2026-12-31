// The console's one question (packages/ui/QuestionDrawer.tsx), found by its title: the act's own button, at the foot of
// the drawer it is asked in.

import type { Locator, Page } from "@playwright/test";

export const yesTo = (page: Page, { title, yes }: { readonly title: string; readonly yes: string }): Locator =>
  page.getByRole("group", { name: title, exact: true }).getByRole("button", { name: yes, exact: true });

/** The act's own button of the question standing now, whatever its title: the one beside No. */
export const yesNow = (page: Page): Locator => page.locator('[role="group"] [data-leaves] + button');
