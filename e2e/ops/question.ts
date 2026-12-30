// The console's one question (packages/ui/QuestionDrawer.tsx), found by its title: the act's own button, at the foot of
// the drawer it is asked in.

import type { Locator, Page } from "@playwright/test";

export const yesTo = (page: Page, { title, yes }: { readonly title: string; readonly yes: string }): Locator =>
  page.getByRole("group", { name: title, exact: true }).getByRole("button", { name: yes, exact: true });
