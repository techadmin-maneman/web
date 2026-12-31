// The screens outside a visit's steps that draw the steps' own parts, or the shared list of choices: each keeps its
// room and its rules, whatever a step's card does with them. Request items is in ./kit-items.e2e.ts.

import type { Locator } from "@playwright/test";
import { expect, test } from "../support.ts";
import { fakeTech } from "./fake-tech.ts";
import { JOB_ID } from "./fixtures.ts";
import { startedThrough } from "./steps-fixtures.ts";
import * as techCopy from "../../apps/tech/src/content.ts";

/** How far a part stands beneath another, or beneath the top of the one it stands in. */
async function between(upper: Locator, lower: Locator, from: "foot" | "top" = "foot"): Promise<number> {
  const [above, below] = [await upper.boundingBox(), await lower.boundingBox()];
  if (above === null || below === null) throw new Error("not drawn");
  return Math.round(below.y - above.y - (from === "foot" ? above.height : 0));
}

const ruleBeneath = (part: Locator) => part.evaluate((each) => getComputedStyle(each).borderBottomWidth);

test("the leave form rules off its last type from the reason beneath", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/leave");
  const types = page.getByRole("group", { name: techCopy.leave.kind });
  await expect(types.getByRole("radio")).toHaveCount(4);
  expect(await ruleBeneath(types.locator("> div > :last-child"))).toBe("1px");
});

test("a job's options stand clear of the page's head, the products ruled off from the looks", async ({ page }) => {
  const fake = await fakeTech(page);
  fake.type = "consultation";
  startedThrough(fake, "before_photos");
  await page.goto(`/jobs/${JOB_ID}/options`);
  const products = page.getByRole("region", { name: techCopy.options.prices });
  const looks = page.getByRole("region", { name: techCopy.options.looksTitle });
  await expect(looks).toBeVisible();
  expect(await between(products, products.getByRole("heading", { level: 2 }), "top"), "over the prices").toBe(20);
  expect(await between(products, looks), "over the looks").toBe(16);
  expect(await ruleBeneath(products.getByRole("listitem").last())).toBe("1px");
});

test("a task's instructions in Guides stand clear of the page's head, ruled beneath the last", async ({ page }) => {
  await fakeTech(page);
  await page.goto("/guides/service");
  await page.getByRole("main").getByRole("list").getByRole("link").first().click();
  const lines = page.getByRole("main").getByRole("list");
  await expect(lines.getByRole("listitem")).toHaveCount(3);
  expect(await between(page.locator("main header"), lines), "over the instructions").toBe(16);
  expect(await ruleBeneath(lines.locator("xpath=.."))).toBe("1px");
});
