// The line a client accepts on Home before we service a patch we did not supply
// (docs/decisions/0406-service-your-own-patch.md), and the way in to booking one. Home's answer is altered on its way,
// as the local database books no such service; what is accepted, and when it is asked, is
// test/worker/booking/own-patch.test.ts's.

import type { Page } from "@playwright/test";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { saveAddress } from "./booking-fixtures.ts";
import { fittedClient } from "./fitted.ts";
import { continueToPayment, OPEN_TIMES, WHEN_STEP } from "./picking.ts";
import { logIn, signIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";

const line = appCopy.home.ownPatch;
const ACCEPT = "**/api/me/own-patch/accept";

/** Home with a service of their own patch booked; `accepted` answers each reading of it. */
async function homeWith(page: Page, accepted: () => boolean | null): Promise<void> {
  await logIn(page, fittedClient().mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  await page.route("**/api/me", (route) => {
    const said = accepted();
    return route.fulfill({ json: { ...me, prompt: null, own_patch: said === null ? null : { accepted: said } } });
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
}

const card = (page: Page) => page.getByRole("region", { name: line.title });
const agree = (page: Page) => card(page).getByRole("button", { name: line.agree });

test("Home with nothing booked offers the service of their own patch beneath a consultation, at its own price", async ({
  page,
}) => {
  await signIn(page);
  await saveAddress(page);
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const nothing = { ...me, state: "nothing_booked", consultation: null, next_visit: null, prompt: null };
  await page.route("**/api/me", (route) => route.fulfill({ json: nothing }));
  await page.reload();
  const consult = page.getByRole("button", { name: appCopy.home.nothing.book });
  const own = page.getByRole("button", { name: appCopy.home.nothing.ownPatch });
  const [first, second] = await Promise.all([consult.boundingBox(), own.boundingBox()]);
  expect([second?.width, second?.height]).toEqual([first?.width, first?.height]);
  expect(second?.y ?? 0).toBeGreaterThan((first?.y ?? 0) + (first?.height ?? 0));
  expect(await axeViolations(page)).toEqual([]);

  const asked = page.waitForRequest((sent) => sent.url().includes("/api/availability"));
  await own.click();
  expect(new URL((await asked).url()).searchParams.get("type")).toBe("service");
  // One service alone, so nothing to choose but the time.
  await expect(page.getByRole("dialog", { name: WHEN_STEP }).locator(OPEN_TIMES).first()).toBeVisible();
  await continueToPayment(page);
  const review = page.getByRole("dialog", { name: appCopy.booking.pay.title });
  await expect(review).toContainText("Service, your own patch");
  await expect(review.getByRole("button", { name: appCopy.booking.pay.pay("Rs. 1,200") })).toBeVisible();
});

test("Home asks for the line on their own patch once, beneath the visit it is for", async ({ page }) => {
  let accepted = false;
  let sent = 0;
  await homeWith(page, () => accepted);
  await page.route(ACCEPT, (route) => {
    sent += 1;
    accepted = true;
    return route.fulfill({ status: 204 });
  });
  await expect(card(page)).toContainText(line.line);
  const [visit, ask] = await Promise.all([
    page.getByRole("region", { name: appCopy.home.next.label }).boundingBox(),
    card(page).boundingBox(),
  ]);
  expect(ask?.y ?? 0).toBeGreaterThanOrEqual((visit?.y ?? 0) + (visit?.height ?? 0));
  expect(await axeViolations(page)).toEqual([]);

  await agree(page).dblclick();
  await expect(card(page)).toHaveCount(0);
  expect(sent).toBe(1);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("Home says why the line could not be accepted, and takes it when tapped again", async ({ page }) => {
  let accepted = false;
  await homeWith(page, () => accepted);
  await page.route(ACCEPT, (route) => route.abort());
  await agree(page).click();
  await expect(card(page).getByRole("alert")).toHaveText(line.failed);
  await expect(agree(page)).toBeEnabled();

  await page.unroute(ACCEPT);
  await page.route(ACCEPT, (route) => {
    accepted = true;
    return route.fulfill({ status: 204 });
  });
  await agree(page).click();
  await expect(card(page)).toHaveCount(0);
});

test("Home lets the line go once it is accepted, though it cannot be read again", async ({ page }) => {
  await homeWith(page, () => false);
  await page.route(ACCEPT, (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/me", (route) => route.abort());
  await agree(page).click();
  await expect(card(page)).toHaveCount(0);
});

test("Home asks nobody who has accepted it, or has no such visit", async ({ page }) => {
  let accepted: boolean | null = true;
  await homeWith(page, () => accepted);
  await expect(card(page)).toHaveCount(0);
  accepted = null;
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});
