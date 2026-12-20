// A person's try-ons under Photos on their page (docs/decisions/0422-one-profile-one-timeline.md): each a before and an
// after side by side, opened with their photographs and logged with them, and large under the slider when pressed.

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { clients, states } from "../../apps/ops/src/content.ts";
import { tryOnChosen, tryOns as copy } from "../../apps/ops/src/content/try-ons.ts";
import { axeViolations } from "../a11y.ts";
import { expect, test } from "../support.ts";
import { openClient, READ_PHOTOS, READ_RECORD, VIEW_PHOTOS } from "./clients-fixtures.ts";
import { fails, jpeg, json, type Answers } from "./fixtures.ts";
import { CLIENT, NEW_RECORD, PHOTOS, TRY_ONS } from "./fixtures/clients.ts";

const [BOTH, NO_LOOK] = TRY_ONS;
const READ_IMAGE = "GET /api/clients/{id}/try-ons/{try_on_id}/{image}";
const isImage = (url: string) => new URL(url).pathname.includes("/try-ons/");

async function openPhotos(page: Page, over: Answers = {}): Promise<void> {
  await openClient(page, `/clients/${CLIENT.id}/photos`, {
    [READ_PHOTOS]: json({ ...PHOTOS, try_ons: TRY_ONS }),
    [READ_IMAGE]: jpeg(readFileSync("design/assets/ba-before.jpg")),
    ...over,
  });
  await page.getByRole("button", { name: clients.photos.open }).click();
}

const part = (page: Page) => page.getByRole("region", { name: copy.title, exact: true });
const pairs = (page: Page) => part(page).getByRole("figure");

test("shows each as a pair with what was chosen and when, and says which image is deleted", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (isImage(request.url())) asked.push(new URL(request.url()).pathname.split("/").slice(-2).join("/"));
  });
  await openPhotos(page);
  await expect(pairs(page)).toHaveCount(3);
  const [first, second, third] = [pairs(page).nth(0), pairs(page).nth(1), pairs(page).nth(2)];
  await expect(first).toContainText(String(tryOnChosen("crown", "black")));
  await expect(first).toContainText("1 Nov 2026");
  await expect(first.getByText(copy.names.photo, { exact: true })).toBeVisible();
  await expect(first.getByText(copy.names.look, { exact: true })).toBeVisible();
  await expect(second.getByRole("img", { name: copy.alt.photo("28 Oct 2026") })).toBeVisible();
  await expect(second).toContainText(copy.deleted.look);
  await expect(third).toContainText(copy.deleted.photo);
  await expect(third).toContainText(copy.deleted.look);
  // Only a pair with both there opens, and nothing deleted is asked for.
  await expect(part(page).getByRole("button")).toHaveCount(1);
  expect(asked.sort()).toEqual([`${BOTH.id}/look`, `${BOTH.id}/photo`, `${NO_LOOK.id}/photo`]);
  expect(await axeViolations(page)).toEqual([]);
});

test("do not hold back the visits' photographs while their own images are on the way", async ({ page }) => {
  const onTheWay = Promise.withResolvers<undefined>();
  await openPhotos(page, {
    [READ_IMAGE]: async (route) => {
      await onTheWay.promise;
      await jpeg(readFileSync("design/assets/ba-before.jpg"))(route);
    },
  });
  await expect(page.getByText(clients.photos.phases.before, { exact: true }).first()).toBeVisible();
  await expect(part(page).getByText(states.loading)).toBeAttached();
  await expect(pairs(page)).toHaveCount(0);
  onTheWay.resolve(undefined);
  await expect(pairs(page)).toHaveCount(3);
  await expect(part(page).getByText(states.loading)).toHaveCount(0);
});

test("opens a pair large under a slider the keyboard moves, and goes back to the pair", async ({ page }) => {
  await openPhotos(page);
  const pair = part(page).getByRole("button", { name: copy.compareOf("1 Nov 2026") });
  await pair.click();
  const large = page.getByRole("dialog", { name: copy.titleOf("1 Nov 2026") });
  const slider = large.getByRole("slider", { name: copy.compare });
  await expect(slider).toHaveAttribute("aria-valuetext", copy.at(50));
  await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", copy.at(51));
  expect(await axeViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(large).toHaveCount(0);
  await expect(pair).toBeFocused();
});

test("are a lead's photographs on their own, and one that would not load says so", async ({ page }) => {
  await openPhotos(page, {
    [READ_RECORD]: json(NEW_RECORD),
    [READ_PHOTOS]: json({ visits: [], try_ons: TRY_ONS.slice(0, 1) }),
    [READ_IMAGE]: (route) =>
      route.request().url().endsWith("/look")
        ? fails(500, "internal_error")(route)
        : jpeg(readFileSync("design/assets/ba-before.jpg"))(route),
  });
  await expect(pairs(page)).toHaveCount(1);
  await expect(pairs(page)).toContainText(clients.photos.errors.unknown);
  await expect(part(page).getByRole("button")).toHaveCount(0);
});

test("asks for none when the opening could not be logged", async ({ page }) => {
  let images = 0;
  page.on("request", (request) => {
    if (isImage(request.url())) images += 1;
  });
  await openPhotos(page, { [VIEW_PHOTOS]: fails(503, "unavailable") });
  await expect(page.getByRole("alert")).toContainText(clients.photos.errors.unavailable);
  await expect(part(page)).toHaveCount(0);
  expect(images).toBe(0);
});
