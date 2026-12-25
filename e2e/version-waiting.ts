// A new version of an app waiting to be loaded, whose message stands at the foot of the window until it is answered
// (packages/ui/UpdateReady.tsx), and how far that message is from the page's own foot.

import type { Page } from "@playwright/test";

/** Has the browser say, from the first page on, that a new version is waiting. */
export async function versionWaiting(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const registration = Object.assign(new EventTarget(), {
      waiting: { postMessage: () => undefined },
      update: () => Promise.resolve(),
    });
    const worker = Object.assign(new EventTarget(), {
      controller: {},
      ready: new Promise(() => undefined),
      register: () => Promise.resolve(registration),
    });
    Object.defineProperty(navigator, "serviceWorker", { value: worker });
  });
}

/** How far the message stands above the page's own foot, in pixels: under 0, it lies over it. */
export async function aboveFoot(page: Page): Promise<number> {
  const said = await page.locator("[data-messages]").getByRole("status").boundingBox();
  const foot = await page.locator("[data-page-foot]").boundingBox();
  if (said === null || foot === null) throw new Error("no message, or no foot");
  return foot.y - said.y - said.height;
}
