// Serving a pincode in a city switched off switches the city on (docs/decisions/0327-a-city-switched-off.md), so each
// way Areas serves one says so first: Served's check, its launch check, a launch scheduled, and Waiting's mark-live.
import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { answer, AREAS, json, PREVIEW, SERVICE_AREA, type Answers } from "./fixtures.ts";
import { open, posted } from "./settings-fixtures.ts";
import * as opsCopy from "../../apps/ops/src/content.ts";
import { review } from "../../packages/ui/words.ts";

const { served, launch, launches } = opsCopy.areas;

/** Settings › Areas with `off` switched off. */
const openAreas = (page: Page, off: string[], extra: Answers = {}) =>
  open(page, "/settings/areas", { "GET /api/service-area": json({ ...SERVICE_AREA, off_cities: off }), ...extra });

/** Gurgaon's tab: Delhi's opens first. */
const gurgaon = (page: Page) => page.getByRole("button", { name: "Gurgaon · 0 of 1" }).click();

/** Serves a pincode from its row's drawer. */
async function serve(page: Page, pincode: string) {
  await page.getByRole("button", { name: served.editLabel(pincode) }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel(served.columns[2]).setChecked(true);
  await drawer.getByRole("button", { name: served.save }).click();
}

// Served at once, with no question: Gurgaon came back on with nothing said.
test("asks before serving a pincode in a city switched off, which it switches on", async ({ page }) => {
  await openAreas(page, ["Gurgaon"], { "POST /api/service-area": json({ changed: 1, served: 2, alerted: 0 }) });
  await gurgaon(page);
  await serve(page, "122018");
  const check = page.getByRole("group", { name: review.title });
  await expect(check).toContainText(launch.switchesOn("Gurgaon"));
  const sent = posted(page, "/api/service-area");
  await check.getByRole("button", { name: review.send }).click();
  expect((await sent).postDataJSON()).toMatchObject({ changes: [{ pincode: "122018", served: true }] });
});

test("says it in the launch check where serving messages people, and not for a city switched on", async ({ page }) => {
  await openAreas(page, ["Delhi"]);
  await serve(page, "110024");
  await expect(page.getByRole("region", { name: launch.label("110024") })).toContainText(launch.switchesOn("Delhi"));

  await openAreas(page, []);
  await serve(page, "110024");
  await expect(page.getByRole("region", { name: launch.label("110024") })).not.toContainText(
    launch.switchesOn("Delhi"),
  );
});

test("says it when a launch is scheduled for a city switched off", async ({ page }) => {
  await openAreas(page, ["Gurgaon"], { "GET /api/pincode-launches/readiness": json({ checks: [] }) });
  await gurgaon(page);
  await page.getByRole("checkbox", { name: served.chosen.one("122018") }).check();
  await page.getByRole("button", { name: launches.schedule }).click();
  await expect(page.getByRole("group", { name: launches.scheduleTitle(1, "Gurgaon") })).toContainText(
    launch.switchesOn("Gurgaon"),
  );
});

test("says it when a pincode of a city switched off is marked live from Waiting", async ({ page }) => {
  const areas = AREAS.areas.map((each) => ({ ...each, city_off: each.pincode === "400050" }));
  await answer(page, {
    "GET /api/waitlist": json({ ...AREAS, areas }),
    "POST /api/pincodes/400050/launch": json(PREVIEW),
  });
  await page.goto("/waitlist");
  await page.getByRole("button", { name: /^Mark 400050 live/ }).click();
  await expect(page.getByRole("region", { name: launch.label("400050") })).toContainText(launch.switchesOn("Mumbai"));
});
