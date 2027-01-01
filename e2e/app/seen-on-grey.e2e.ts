// Nothing on one of the app's grey pages is filled with that grey (./seen-on-grey.ts): while a page loads, where it did not,
// and once it has, its photographs not loaded; and in the booking sheet, which is grey too.

import type { Page } from "@playwright/test";
import * as appCopy from "../../apps/app/src/content.ts";
import { expect, test } from "../support.ts";
import { openSheet, toWindows } from "./booking-fixtures.ts";
import { fittedClient } from "./fitted.ts";
import { lostOnGrey } from "./seen-on-grey.ts";
import { logIn } from "./signed-in.ts";

/** What the page reads for itself, past who is signed in. */
const isRead = ({ pathname }: URL) =>
  pathname.startsWith("/api/") && !pathname.startsWith("/api/auth/") && pathname !== "/api/me";

const settled = async (page: Page) => {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
};

const PAGES: Readonly<Record<string, () => string>> = {
  Home: () => "/",
  Visits: () => "/visits",
  "a past visit": () => `/visits/${fittedClient().firstFit.id}`,
  Photos: () => "/photos",
  Rewards: () => "/rewards",
  "who has been fitted": () => "/rewards/invited",
  Payments: () => "/profile/payments",
  "one payment": () => `/profile/payments/${fittedClient().servicePayment}`,
  "an issue": () => "/visits/issues/MM-ISS-9999",
  "reporting an issue": () => `/visits/issues/new?visit=${fittedClient().firstFit.id}`,
  "the hair patch": () => "/hair-patch",
  "the hair patches compared": () => "/hair-patches",
};
for (const [name, path] of Object.entries(PAGES)) {
  test(`nothing on ${name} is lost on its grey, loading, not loaded and loaded`, async ({ page }) => {
    await logIn(page, fittedClient().mobile);
    await page.getByRole("navigation", { name: appCopy.shell.tabsLabel }).waitFor();
    await page.route(isRead, () => new Promise<void>(() => undefined));
    await page.goto(path());
    await settled(page);
    expect.soft(await lostOnGrey(page), "loading").toEqual([]);

    await page.unroute(isRead);
    await page.route(isRead, (route) =>
      route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "e2e" } } }),
    );
    await page.reload();
    await settled(page);
    await page.waitForLoadState("networkidle");
    expect.soft(await lostOnGrey(page), "not loaded").toEqual([]);

    await page.unroute(isRead);
    await page.route("**/api/photos/{file,small}/**", (route) => route.fulfill({ status: 410 }));
    await page.reload();
    await settled(page);
    await page.waitForLoadState("networkidle");
    expect.soft(await lostOnGrey(page), "loaded, its photographs not").toEqual([]);
  });
}

test("nothing on an issue's page is lost on its grey, its photograph not uploaded", async ({ page }) => {
  await logIn(page, fittedClient().mobile);
  await page.getByRole("navigation", { name: appCopy.shell.tabsLabel }).waitFor();
  const at = "2030-09-19T04:30:00.000Z";
  const issue = {
    ...{ kind: "report", id: "00000000-0000-4000-8000-000000000001", reference: "MM-ISS-9999", category: "itching" },
    ...{ state: "open", raised_at: at, visit_id: fittedClient().firstFit.id, text: "It itches.", photos: 1 },
    events: [{ at, kind: "you", name: null, text: "It itches." }],
  };
  await page.route("**/api/me/problems", (route) => route.fulfill({ json: { issues: [issue] } }));
  await page.goto("/visits/issues/MM-ISS-9999?photos=2");
  await expect(page.getByText(appCopy.issues.raise.photoFailed)).toBeVisible();
  expect(await lostOnGrey(page)).toEqual([]);
});

test("the room of each photograph is seen on Photos' grey while it is on its way", async ({ page }) => {
  await logIn(page, fittedClient().mobile);
  await page.getByRole("navigation", { name: appCopy.shell.tabsLabel }).waitFor();
  await page.route("**/api/photos/{file,small}/**", () => new Promise<void>(() => undefined));
  await page.goto("/photos", { waitUntil: "commit" });
  await expect(page.getByRole("heading", { level: 2, name: appCopy.photos.everyVisit })).toBeVisible();
  expect(await lostOnGrey(page)).toEqual([]);
});

test("nothing in the booking sheet is lost on its grey, while its days load", async ({ page }) => {
  await page.route("**/api/availability*", () => new Promise<void>(() => undefined));
  const asked = page.waitForRequest("**/api/availability*");
  await openSheet(page);
  await asked;
  await expect(page.getByRole("dialog")).toBeVisible();
  expect.soft(await lostOnGrey(page), "loading").toEqual([]);
});

test("nothing in the booking sheet is lost on its grey once a day is chosen", async ({ page }) => {
  await toWindows(page);
  expect(await lostOnGrey(page)).toEqual([]);
});
