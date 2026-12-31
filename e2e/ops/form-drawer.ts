// A form in the console's drawer (@maneman/ui/Drawer) while it sends: its answer held back until a test has looked
// at it, and everything in it out of use.

import { expect, type Locator, type Page, type Route } from "@playwright/test";
import { EDITING } from "../../apps/ops/src/content/common.ts";

type Reply = (route: Route) => Promise<void>;

/** A write answered only once let go. */
export function heldBack(reply: Reply): { readonly reply: Reply; readonly release: () => void } {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    reply: async (route) => {
      await held;
      await reply(route);
    },
    release: () => {
      release();
    },
  };
}

/** Out of use: disabled, or in what a question holds still while its act is sent. */
async function expectOutOfUse(control: Locator): Promise<void> {
  await expect
    .poll(() => control.evaluate((element) => element.closest(":disabled, [aria-disabled='true'], [inert]") !== null))
    .toBe(true);
}

/** Every box and button seen in the drawer out of use, the one pressed showing it is busy, and no way to close it. */
export async function expectSending(drawer: Locator): Promise<void> {
  const busy = drawer.locator("button[aria-busy='true']");
  await expect(busy).toHaveCount(1);
  for (const box of await drawer.locator("input, select, textarea").filter({ visible: true }).all())
    await expectOutOfUse(box);
  const others = drawer.locator("button:not([aria-busy='true'])").filter({ visible: true });
  for (const button of await others.all()) await expectOutOfUse(button);
  await drawer.page().keyboard.press("Escape");
  await expect(busy).toHaveCount(1);
}

/** The drawer open on a record, found by its name once: while a value's step is open it is named for the value. */
export async function drawerNamed(page: Page, name: string, exact = false): Promise<Locator> {
  await expect(page.getByRole("dialog", { name, exact })).toBeVisible();
  return page.getByRole("dialog");
}

/** Save, at the foot of the step a value is changed in. */
export const saveIn = (page: Page): Locator => page.getByRole("dialog").getByRole("button", { name: EDITING.save });

/** "Saved", said at the foot of the window. */
export const saidSaved = (page: Page): Locator => page.getByRole("status").filter({ hasText: EDITING.saved });
