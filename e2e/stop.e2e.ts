// /stop while the answer to its tap is on its way (site/src/pages/stop.astro); the rest of it is in ./home.e2e.ts.

import { expect, test, visit } from "./support.ts";
import * as siteCopy from "../site/src/content/site.ts";

test("/stop shows it is stopping them, and a second tap sends nothing", async ({ page }) => {
  let sent = 0;
  const { promise: held, resolve: answer } = Promise.withResolvers<undefined>();
  await page.route("**/api/stop", async (route) => {
    sent += 1;
    await held;
    await route.fulfill({ json: { purpose: "whatsapp_launches" } });
  });
  await visit(page, "/stop#the-token");
  const stop = page.getByRole("button", { name: siteCopy.stopMessages.ask.button });
  const before = await stop.boundingBox();
  await stop.click();
  await expect(stop).toHaveAttribute("aria-busy", "true");
  await expect(stop.locator("[class*='spinner']")).toBeVisible();
  expect(await stop.boundingBox()).toEqual(before);
  await stop.click({ force: true });
  answer(undefined);
  await expect(page.getByRole("heading", { name: siteCopy.stopMessages.done.title })).toBeFocused();
  expect(sent).toBe(1);
});
