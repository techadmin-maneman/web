// What stands in for a thing is as tall as it, and where it will be, so nothing moves under a finger as it comes; an
// empty list's line starts where its section's title does.

import type { Locator } from "@playwright/test";
import { areas } from "../../apps/ops/src/content/areas.ts";
import { clientCity } from "../../apps/ops/src/content/client-city.ts";
import { foundUs } from "../../apps/ops/src/content/found-us.ts";
import { DISMISS } from "../../packages/ui/words.ts";
import { expect, test } from "../support.ts";
import { answer, json } from "./fixtures.ts";
import { open } from "./settings-fixtures.ts";

const SIZES = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];
const box = async (of: Locator) => {
  const drawn = await of.boundingBox();
  if (drawn === null) throw new Error("not drawn");
  return drawn;
};

for (const size of SIZES) {
  test(`a new client's city moves nothing as the cities come, at ${String(size.width)} px`, async ({ page }) => {
    await page.setViewportSize(size);
    const { promise: come, resolve } = Promise.withResolvers<undefined>();
    await answer(page, {
      "GET /api/cities/to-find": async (route) => {
        await come;
        await json({ served: ["Delhi"], waitlist: [] })(route);
      },
    });
    await page.goto("/clients");
    await page.getByRole("button", { name: foundUs.call.open }).click();
    const drawer = page.getByRole("dialog");
    const shape = drawer.locator("[data-roomed]");
    await expect(shape).toBeVisible();
    const cancel = drawer.getByRole("button", { name: DISMISS.cancel });
    // Once the drawer has come to rest.
    await expect.poll(async () => (await box(cancel)).x + (await box(cancel)).width).toBeLessThanOrEqual(size.width);
    await expect(drawer.getByPlaceholder(clientCity.find)).toHaveCount(0);
    // On a phone the sheet stands on its foot, so what moves is its head.
    const stands = async () => [(await box(drawer)).y, (await box(cancel)).y].map(Math.round);
    const waited = await stands();
    resolve(undefined);
    await expect(shape).toHaveCount(0);
    expect(await stands()).toEqual(waited);
  });

  test(`an empty list of launches starts at its title's edge, at ${String(size.width)} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page, "/settings/areas", { "GET /api/pincode-launches": json({ launches: [] }) });
    const tile = page.getByText(areas.launches.none, { exact: true }).locator("..");
    const title = page.getByText(areas.launches.title, { exact: true }).first();
    expect((await box(tile)).x).toBeCloseTo((await box(title)).x, 0);
  });
}
