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

/** Whether a press on the page's last control reaches it, with the page scrolled to its end, and not the message. */
export function lastReached(page: Page): Promise<boolean> {
  const last = page.locator("[data-page-end] :is(a, button, input, textarea)").last();
  return last.evaluate((shown) => {
    for (let at = shown.parentElement; at !== null; at = at.parentElement) at.scrollTop = at.scrollHeight;
    const { left, top, width, height } = shown.getBoundingClientRect();
    // Its last line too, which a message would lie over first.
    return [top + height / 2, top + height - 2].every((y) =>
      shown.contains(document.elementFromPoint(left + width / 2, y)),
    );
  });
}
