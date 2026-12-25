// A service of the visitor's own patch, booked on /book and paid for on Razorpay's page before it is booked
// (docs/decisions/0406-service-your-own-patch.md). Every name, number and price here is made up.

import type { Page } from "@playwright/test";
import { fillAddress } from "./address-form.ts";
import {
  answerOpen,
  BOOKED,
  FULL,
  mockApi,
  OPEN_WINDOWS,
  openDays,
  openForm,
  SERVED,
  startTimes,
  toAddress,
} from "./book-fixtures.ts";
import * as referralCopy from "../site/src/content/referral.ts";
import * as siteCopy from "../site/src/content/site.ts";
import { linesOfLastTwo } from "./holds.ts";
import { axeViolations } from "./a11y.ts";
import { analyticsEvents, enterNumberCode, expect, NUMBER_CODE_ID, test } from "./support.ts";

const PAY_PAGE = "https://rzp.io/rzp/own-patch";
const HOLD_ID = "5b0a3f52-3c0b-4a47-9f0e-2f1f6a1d9c11";
const TO_PAY = { ...BOOKED, state: "to_pay", pay_url: PAY_PAGE, hold_id: HOLD_ID };
const { consultation } = referralCopy.referral;

const priced = (plan: string) => openDays().map((day) => ({ ...day, price: plan === "own_patch" ? 120_000 : null }));
const plans = (page: Page) => page.getByRole("group", { name: consultation.plan.legend });
const ownPatch = (page: Page) => plans(page).getByRole("radio", { name: "Service my own hair patch" });

/** /book at the visit, every day's price known, and Razorpay's page a page of its own. */
async function atTheVisit(page: Page) {
  const requests = await mockApi(page, { consultation: { status: 201, body: TO_PAY } });
  await answerOpen(page, priced);
  await page.route(PAY_PAGE, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Pay Rs. 1,200</h1>" }));
  await openForm(page);
  return requests;
}

test("books a service of their own hair patch, and goes on to pay for it", async ({ page }) => {
  const requests = await atTheVisit(page);
  await expect(plans(page).getByRole("radio")).toHaveCount(3);
  expect(await linesOfLastTwo(plans(page).getByText("Service my own hair patch"))).toBe(1);
  await ownPatch(page).check();
  await expect(page.getByText("60 minutes at home. Rs. 1,200, paid online when you book.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteCopy.booking.titleOwnPatch);
  expect(await axeViolations(page)).toEqual([]);

  await toAddress(page);
  await expect(page.getByLabel(consultation.code.label)).toHaveCount(0);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  await expect(page).toHaveURL(PAY_PAGE);
  const sent = requests[0]?.postDataJSON() as Record<string, unknown>;
  expect(sent).toMatchObject({ own_patch: true, window: "morning", number_code_id: NUMBER_CODE_ID });
  expect(sent).not.toHaveProperty("one_visit");
});

/** Every day's price known, and the first start of the first day held, as theirs is while its link is open. */
const withTheirsHeld = (plan: string) =>
  priced(plan).map((day, at) => ({
    ...day,
    starts: day.starts.map((start, nth) => ({ ...start, open: !(at === 0 && nth === 0) })),
  }));

/** Sent on to Razorpay's page for their own patch, and back, with nothing paid on this page's word. */
async function thereAndBack(page: Page, answered: () => Promise<URL[]>) {
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  await expect(page).toHaveURL(PAY_PAGE);
  const asked = await answered();
  await page.goBack();
  // Pressed again, as anyone would, where the first press came as the page was only just back.
  await expect(async () => {
    await page.getByRole("button", { name: siteCopy.booking.next }).click({ timeout: 1_000 });
    await expect(plans(page)).toBeVisible({ timeout: 3_000 });
  }).toPass();
  return asked;
}

// Their own time was struck out, and nothing said whose it was.
test("says where their link is when they come back from Razorpay, while it can be paid", async ({ page }) => {
  await atTheVisit(page);
  const line = page.getByText(consultation.plan.ownPatchLink);
  const asked = await thereAndBack(page, () => answerOpen(page, withTheirsHeld, false, true));
  await expect(line).toBeVisible();
  expect(asked.map((url) => url.searchParams.get("hold"))).toContain(HOLD_ID);
  await expect(startTimes(page).getByRole("radio", { name: /^9:00 am/ })).toBeDisabled();
  expect(await axeViolations(page)).toEqual([]);
  // It is of their own patch alone.
  await plans(page)
    .getByRole("radio", { name: /^Demo and fit/ })
    .check();
  await expect(line).toHaveCount(0);
  await ownPatch(page).check();
  await expect(line).toBeVisible();

  // The link has closed unpaid, and the time is anyone's again.
  await answerOpen(page, priced);
  await page.reload();
  await expect(ownPatch(page)).toBeChecked();
  await expect(startTimes(page).getByRole("radio", { name: "9:00 am" })).toBeEnabled();
  await expect(line).toHaveCount(0);
});

// The time reads as taken in each: a line of a link to pay was shown to someone who had paid it, and to someone whose link
// had closed and whose time another had booked.
test("says nothing of a link paid or closed, though their time is taken", async ({ page }) => {
  await atTheVisit(page);
  const asked = await thereAndBack(page, () => answerOpen(page, withTheirsHeld));
  await expect(startTimes(page).getByRole("radio", { name: /^9:00 am/ })).toBeDisabled();
  await expect(page.getByText(/Rs\.\s1,200, paid online/)).toBeVisible();
  await expect(page.getByText(consultation.plan.ownPatchLink)).toHaveCount(0);
  expect(asked.map((url) => url.searchParams.get("hold"))).toContain(HOLD_ID);
});

// The line sends them to WhatsApp to pay, and the tab they came back to still sent them there.
test("takes the line of their link away once they have paid it elsewhere and come back to the tab", async ({
  page,
}) => {
  await atTheVisit(page);
  const line = page.getByText(consultation.plan.ownPatchLink);
  await thereAndBack(page, () => answerOpen(page, withTheirsHeld, false, true));
  await expect(line).toBeVisible();
  const show = (state: DocumentVisibilityState) =>
    page.evaluate((now) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => now });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await show("hidden");
  await answerOpen(page, withTheirsHeld);
  await expect(line).toBeVisible();
  await show("visible");
  await expect(line).toHaveCount(0);
});

test("keeps the room of the line of their link until it is known to wait", async ({ page }) => {
  await atTheVisit(page);
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  const line = page.getByText(consultation.plan.ownPatchLink);
  /** How far what follows the plans is below their top: both read at once, as the page may be scrolling. */
  const below = () =>
    plans(page).evaluate(
      (choice) => (choice.nextElementSibling?.getBoundingClientRect().top ?? 0) - choice.getBoundingClientRect().top,
    );
  await thereAndBack(page, () => answerOpen(page, withTheirsHeld, false, true));
  await expect(line).toBeVisible();
  await page.route(OPEN_WINDOWS, async (route) => {
    await held;
    return route.fallback();
  });
  await page.reload();
  await expect(ownPatch(page)).toBeChecked();
  await expect(line).toBeHidden();
  // In the page's own type, which takes the place of the first drawn.
  await expect
    .poll(() => page.evaluate(() => [...document.fonts].some(({ status }) => status === "loaded")))
    .toBe(true);
  await page.evaluate(() => document.fonts.ready);
  const before = await below();
  letGo(undefined);
  await expect(line).toBeVisible();
  expect(await below()).toBe(before);
});

test("counts nothing as booked before it is paid", async ({ page }) => {
  await atTheVisit(page);
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  // Razorpay's page never takes this one's place, so it can still be asked what it counted.
  await page.route(PAY_PAGE, (route) => route.fulfill({ status: 204 }));
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  await expect(page.getByRole("button", { name: siteCopy.booking.saving })).toBeVisible();
  expect((await analyticsEvents(page)).filter(([name]) => name === "booking_confirmed")).toEqual([]);
});

test("asks afresh when they come back from Razorpay and press again", async ({ page }) => {
  const requests = await atTheVisit(page);
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  await expect(page).toHaveURL(PAY_PAGE);
  await page.goBack();
  // Loaded again rather than kept as it was left, it still books their own patch: the time is chosen once more, and
  // the button says no price until it is.
  const pay = page.getByRole("button", { name: "Pay Rs. 1,200" });
  const next = page.getByRole("button", { name: siteCopy.booking.next });
  await expect(next).toBeVisible();
  await expect(pay).toHaveCount(0);
  await next.click();
  await expect(startTimes(page).getByRole("radio", { name: "9:00 am" })).toBeFocused();
  await expect(ownPatch(page)).toBeChecked();
  // A tap as the page settles on the times is taken for the second of two, and let go.
  await expect(() => toAddress(page)).toPass();
  await fillAddress(page);
  await pay.click();
  await expect(page).toHaveURL(PAY_PAGE);
  expect(requests).toHaveLength(2);
  const keys = requests.map((request) => request.headers()["idempotency-key"]);
  expect(new Set(keys).size).toBe(2);
});

test("keeps the price's room while it loads, and says none where it is not sold", async ({ page }) => {
  await atTheVisit(page);
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  await page.route(OPEN_WINDOWS, async (route) => {
    if (route.request().url().includes("own_patch")) await held;
    return route.fallback();
  });
  await ownPatch(page).check();
  const dates = page.getByRole("group", { name: consultation.date });
  const before = await dates.boundingBox();
  const price = page.getByText(/Rs\.\s1,200/);
  await expect(price).toBeHidden();
  letGo(undefined);
  await expect(price).toBeVisible();
  expect((await dates.boundingBox())?.y).toBe(before?.y);
});

test("offers WhatsApp where a service of their own hair patch cannot be sold", async ({ page }) => {
  await atTheVisit(page);
  await answerOpen(page, (plan) =>
    plan === "own_patch" ? openDays({}, FULL).map((day) => ({ ...day, starts: [] })) : priced(plan),
  );
  await ownPatch(page).check();
  await expect(page.getByText(consultation.noneOpen)).toBeVisible();
  await expect(page.getByText(/paid online/)).toBeHidden();
  await expect(page.getByRole("button", { name: siteCopy.booking.next })).toHaveCount(0);
});

test("tells a number with such a service to come of it, and books no other", async ({ page }) => {
  await atTheVisit(page);
  const consultationToCome = {
    ...{ date: "2026-10-06", window: "morning", hours: { start: "09:00", end: "12:00" } },
    ...{ starts_at: "2026-10-06T03:30:00.000Z", arrives_by: "2026-10-06T04:00:00.000Z" },
  };
  const known = { state: "not_booked", reason: "consultation_exists", consultation: consultationToCome };
  await page.route("**/api/consultation", (route) =>
    route.fulfill({ status: 201, json: { ...known, person_key: BOOKED.person_key } }),
  );
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  await expect(page.getByText(referralCopy.referral.known.service_exists.body)).toBeVisible();
});

test("can be pressed again where Razorpay's page never opens, and after a refusal", async ({ page }) => {
  await atTheVisit(page);
  let refuses = true;
  await page.route("**/api/consultation", (route) =>
    refuses
      ? route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "r" } } })
      : route.fallback(),
  );
  await page.route(PAY_PAGE, (route) => route.fulfill({ status: 204 }));
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  const pay = page.getByRole("button", { name: "Pay Rs. 1,200" });
  await pay.click();
  await expect(page.getByText(referralCopy.referral.errors.other)).toBeVisible();
  refuses = false;
  await pay.click();
  await expect(page.getByRole("button", { name: siteCopy.booking.saving })).toBeVisible();
  await expect(page.getByText(referralCopy.referral.errors.other)).toHaveCount(0);
  // Nothing said the page had not opened.
  await expect(page.getByText(referralCopy.referral.errors.other)).toBeVisible({ timeout: 15_000 });
  await expect(pay).toBeVisible();
});

test("goes on to Razorpay's own page alone", async ({ page }) => {
  await atTheVisit(page);
  const elsewhere = "https://rzp.io.example/pay";
  await page.route("**/api/consultation", (route) =>
    route.fulfill({ status: 201, json: { ...TO_PAY, pay_url: elsewhere } }),
  );
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  await expect(page.getByText(referralCopy.referral.errors.other)).toBeVisible();
  await expect(page).toHaveURL(/\/book$/);
});

// A first step gone back to was headed with the service paid for, over words that call the visit free.
test("heads the first step as it opens, gone back to with their own patch chosen", async ({ page }) => {
  await atTheVisit(page);
  await ownPatch(page).check();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteCopy.booking.title);
  await page.goForward();
  await expect(ownPatch(page)).toBeChecked();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(siteCopy.booking.titleOwnPatch);
});

// A number's proof lasts half an hour, and a payment link up to a day.
test("asks for a new code to pay, in words that say so", async ({ page }) => {
  await atTheVisit(page);
  let stale = true;
  await page.route("**/api/consultation", (route) => {
    if (!stale) return route.fallback();
    stale = false;
    return route.fulfill({ status: 403, json: { error: { code: "number_not_proved", request_id: "r" } } });
  });
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  const pay = page.getByRole("button", { name: "Pay Rs. 1,200" });
  await pay.click();
  await expect(page.getByText(referralCopy.referral.errors.notProvedToPay)).toBeVisible();
  await pay.click();
  await enterNumberCode(page, siteCopy.booking.confirmNumber);
  await expect(page).toHaveURL(PAY_PAGE);
});

test("is left out where it is not sold", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/pincodes/*", (route) => route.fulfill({ json: { ...SERVED, own_patch_sold: false } }));
  await openForm(page);
  await expect(plans(page).getByRole("radio")).toHaveCount(2);
});

// Safari brings the page back as it was left, its button still waiting; the tests' browsers always load it again.
test("can be pressed at once when the browser kept the page as it was left", async ({ page }) => {
  await atTheVisit(page);
  await page.route(PAY_PAGE, (route) => route.fulfill({ status: 204 }));
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  const sentOn = page.waitForRequest(PAY_PAGE);
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  await sentOn;
  await expect(page.getByRole("button", { name: siteCopy.booking.saving })).toBeVisible();
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  // Well before the button gives up waiting on its own, which it must not do after either: the page did open.
  await expect(page.getByRole("button", { name: "Pay Rs. 1,200" })).toBeVisible({ timeout: 3000 });
  await page.waitForTimeout(10_500);
  await expect(page.getByText(referralCopy.referral.errors.other)).toHaveCount(0);
});

// The line that the page had not opened stood over every refusal after it, and over another choice.
test("says what is wrong now, not that a page never opened before", async ({ page }) => {
  await atTheVisit(page);
  await page.route(PAY_PAGE, (route) => route.fulfill({ status: 204 }));
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  const pay = page.getByRole("button", { name: "Pay Rs. 1,200" });
  const unopened = page.getByText(referralCopy.referral.errors.other);
  await pay.click();
  await expect(unopened).toBeVisible({ timeout: 15_000 });
  await page.route("**/api/consultation", (route) =>
    route.fulfill({ status: 409, json: { error: { code: "taken", request_id: "r" } } }),
  );
  await pay.click();
  await expect(page.getByText(referralCopy.referral.errors.taken)).toBeVisible();
  await expect(unopened).toHaveCount(0);
});

test("leaves the line behind with the step it was said at", async ({ page }) => {
  await atTheVisit(page);
  await page.route(PAY_PAGE, (route) => route.fulfill({ status: 204 }));
  await ownPatch(page).check();
  await toAddress(page);
  await fillAddress(page);
  await page.getByRole("button", { name: "Pay Rs. 1,200" }).click();
  const unopened = page.getByText(referralCopy.referral.errors.other);
  await expect(unopened).toBeVisible({ timeout: 15_000 });
  await page.goBack();
  await expect(plans(page)).toBeVisible();
  await expect(unopened).toHaveCount(0);
});
