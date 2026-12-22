// A form in the console's drawer (@maneman/ui/FormDrawer) while it sends: its answer held back until a test has looked
// at it, and everything in it out of use.

import { expect, type Locator, type Route } from "@playwright/test";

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

/** Every box and button in the drawer out of use, the one pressed showing it is busy, and no way to close it. */
export async function expectSending(drawer: Locator): Promise<void> {
  const busy = drawer.locator("button[aria-busy='true']");
  await expect(busy).toHaveCount(1);
  for (const box of await drawer.locator("input, select, textarea").all()) await expect(box).toBeDisabled();
  for (const button of await drawer.locator("button:not([aria-busy='true'])").all())
    await expect(button).toBeDisabled();
  await drawer.page().keyboard.press("Escape");
  await expect(busy).toHaveCount(1);
}
