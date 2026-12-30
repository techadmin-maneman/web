import { dayMonth, weekdayName } from "../../packages/web-kit/dates.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { expect, newTabLink, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { fittedClient } from "./fitted.ts";
import { logIn } from "./signed-in.ts";
import { tab } from "./fitted-fixtures.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { plainSpaces } from "../../packages/web-kit/kept-whole.ts";

// A visit paid for that FSM has not taken yet, as while FSM refuses it and it waits for ops
// (docs/decisions/0095-a-booking-fsm-refuses-is-held.md): Home neither says it is booked nor that the money is gone,
// and offers nothing to book in its place. The API's answer is altered on its way, as FSM refuses nothing locally.
test("Home says a paid visit FSM has not taken yet is being booked, with the payment in", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const waiting = {
    type: "service",
    date: "2027-09-25",
    window: "morning",
    hours: { start: "09:00", end: "12:00" },
    paid: true,
    one_visit: null,
    told: true,
  };
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, next_visit: null, prompt: null, being_booked: waiting } }),
  );
  await page.reload();

  const card = page.getByRole("region", { name: appCopy.home.next.label });
  await expect(card).toContainText(plainDay("2027-09-25"));
  await expect(card).toContainText("Morning, 9:00 am–12:00 pm");
  await expect(card).toContainText(appCopy.VISIT_TYPES.service);
  await expect(card).toContainText(appCopy.booking.paidIn);
  await expect(card).toContainText(appCopy.home.beingBooked.told);
  await expect(page.getByRole("button", { name: appCopy.home.reschedule })).toHaveCount(0);
  await expect(page.getByRole("button", { name: appCopy.home.next.book })).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});

// While FSM held a booking, Home said it was being booked and Visits said "Nothing booked yet.". A
// consultation and fit booked on /book read "We are booking your visit" while the site had said it was booked. Both
// answers are altered on their way, as above.
test("Visits lists a visit FSM has not taken yet as Home says it, a consultation and fit as booked", async ({
  page,
}) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const list = await page.evaluate(async () => (await fetch("/api/visits")).json() as Promise<Record<string, unknown>>);
  const price = { covered: false, code: null };
  const waiting = {
    type: "first_fit",
    date: "2027-09-25",
    window: "morning",
    hours: { start: "09:00", end: "12:00" },
    paid: false,
    one_visit: price,
    told: false,
  };
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, next_visit: null, prompt: null, being_booked: waiting } }),
  );
  await page.route("**/api/visits", (route) => route.fulfill({ json: { ...list, upcoming: [] } }));
  await page.reload();
  const home = page.getByRole("region", { name: appCopy.home.oneVisit.label });
  await expect(home).toContainText(`${weekdayName("2027-09-25")} ${dayMonth("2027-09-25")}`);
  // No price before the consultation (docs/decisions/0361-prices-after-the-consultation.md).
  await expect(home).toContainText(appCopy.home.oneVisit.unpriced);
  await expect(home).not.toContainText("Rs.");
  await expect(home).not.toContainText(appCopy.home.beingBooked.free);
  // Nothing paid and no consent to visit messages, so no WhatsApp is promised.
  await expect(home).not.toContainText("We will message you on WhatsApp");

  await tab(page, "Visits").click();
  const card = page.getByRole("main").getByRole("listitem").first();
  await expect(card).toContainText(appCopy.ONE_VISIT);
  await expect(card).toContainText("Saturday · 9:00 am–12:00 pm");
  await expect(card).not.toContainText(appCopy.home.beingBooked.free);
  await expect(page.getByText(appCopy.home.next.none)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});

// Visits tags a consultation from the site Free, or Requested while it is only asked for; a consultation and fit costs
// something once fitted, so is never tagged Free. The API's answers are altered on their way, as above.
test("Visits tags a consultation free, asked for, or neither when it is a consultation and fit", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const list = await page.evaluate(async () => (await fetch("/api/visits")).json() as Promise<Record<string, unknown>>);
  const consultation = {
    date: "2027-09-25",
    window: "morning",
    hours: { start: "09:00", end: "12:00" },
    window_label: null,
    place: "Gurgaon",
    requested: false,
    one_visit: null,
  };
  let shown: Record<string, unknown> = consultation;
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, next_visit: null, being_booked: null, prompt: null, consultation: shown } }),
  );
  await page.route("**/api/visits", (route) => route.fulfill({ json: { ...list, upcoming: [] } }));
  const row = page.getByRole("main").getByRole("listitem").first();
  const opened = async () => {
    await page.goto("/visits");
    await expect(row).toContainText("Saturday · 9");
  };

  await opened();
  await expect(row.getByText(appCopy.visits.free, { exact: true })).toBeVisible();
  shown = { ...consultation, requested: true };
  await opened();
  await expect(row.getByText(appCopy.visits.requested, { exact: true })).toBeVisible();
  await expect(row.getByText(appCopy.visits.free, { exact: true })).toHaveCount(0);
  shown = { ...consultation, one_visit: { covered: false, code: null } };
  await opened();
  await expect(row).toContainText(appCopy.ONE_VISIT);
  await expect(row.getByText(appCopy.visits.free, { exact: true })).toHaveCount(0);
});

// A consultation and fit in one visit read "First fit · 180 minutes", with no word of the link it is paid by; it gives
// no price before the consultation. The API's answers are altered on their way, as the local database books no one visit.
test("Home and Visits name a consultation and fit, that it is paid only if the client goes ahead, and what to expect", async ({
  page,
}) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const list = await page.evaluate(async () => (await fetch("/api/visits")).json() as Promise<Record<string, unknown>>);
  const oneVisit = {
    ...(me.next_visit as Record<string, unknown>),
    type: "first_fit",
    length_minutes: 180,
    one_visit: { covered: false, code: "TENPC" },
  };
  // First fits changed in the app, so Change opens the sheet, named as the card names the visit.
  const booking = me.booking as { self_serve_kinds: string[] };
  const changeable = { ...booking, self_serve_kinds: [...booking.self_serve_kinds, "first_fit"] };
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, next_visit: oneVisit, prompt: null, booking: changeable } }),
  );
  await page.route("**/api/visits", (route) => route.fulfill({ json: { ...list, upcoming: [oneVisit] } }));
  await page.reload();

  const card = page.getByRole("region", { name: appCopy.home.oneVisit.label });
  await expect(card).toContainText(appCopy.ONE_VISIT);
  await expect(card).toContainText(/about 3\shours/);
  await expect(card).toContainText(appCopy.home.oneVisit.unpriced);
  await expect(card).toContainText("Code TENPC applied");
  await expect(card).toContainText(appCopy.home.oneVisit.paidBy);
  await expect(page.getByRole("region", { name: appCopy.home.expect.labelOneVisit })).toContainText(
    "Choose your hair patch, fitted there and then.",
  );
  expect(await axeViolations(page)).toEqual([]);
  await card.getByRole("button", { name: appCopy.home.reschedule }).click();
  await expect(page.getByRole("dialog", { name: new RegExp(`^${appCopy.ONE_VISIT} on `) })).toBeVisible();
  await page.keyboard.press("Escape");

  await tab(page, "Visits").click();
  const row = page.getByRole("main").getByRole("link").first();
  await expect(row).toContainText(appCopy.ONE_VISIT);
  await expect(row).toContainText(/day · 12:00–12:30\spm/);
});

// Paid before the fit (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): the card, what to expect and Payments
// say it is paid in the app before the fit, never by a link once fitted.
test("Home and Payments say a consultation and fit is paid in the app before the fit", async ({ page }) => {
  await logIn(page, fittedClient().mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const oneVisit = {
    ...(me.next_visit as Record<string, unknown>),
    type: "first_fit",
    length_minutes: 180,
    one_visit: { covered: false, code: null },
  };
  const booking = { ...(me.booking as Record<string, unknown>), pay_before_fit: true };
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, state: "lead", next_visit: oneVisit, prompt: null, booking } }),
  );
  await page.reload();

  const card = page.getByRole("region", { name: appCopy.home.oneVisit.label });
  await expect(card).toContainText(appCopy.home.oneVisit.paidInApp);
  await expect(card).not.toContainText(appCopy.home.oneVisit.paidBy);
  await expect(page.getByRole("region", { name: appCopy.home.expect.labelOneVisit })).toContainText(
    appCopy.home.oneVisit.expectInApp[2],
  );
  expect(await axeViolations(page)).toEqual([]);

  const paid = await page.evaluate(
    async () => (await fetch("/api/payments")).json() as Promise<Record<string, unknown>>,
  );
  await page.route("**/api/payments", (route) =>
    route.fulfill({ json: { ...paid, entries: [], credits: [], owed: [] } }),
  );
  await page.goto("/profile/payments");
  for (const line of appCopy.empty.paymentsOneVisitInApp.lines) await expect(page.getByText(line)).toBeVisible();
});

// Once fitted, the link to pay by lived only in Razorpay's SMS.
test("Home and Payments show a payment owed once fitted, with the link to pay by", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const owed = {
    purpose: "visit",
    visit_id: client.firstFit.id,
    date: client.firstFit.date,
    amount: 4_500_000,
    product: "Mane Man Natural hair patch",
    url: "https://rzp.io/i/natural",
  };
  await page.route("**/api/me", (route) => route.fulfill({ json: { ...me, payment_owed: owed } }));
  await page.reload();

  const home = page.getByRole("region", { name: appCopy.home.owed.label });
  await expect(
    home.getByText(appCopy.home.owed.line("Mane Man Natural hair patch", "Rs. 45,000"), { exact: true }),
  ).toBeVisible();
  await expect(
    home.getByRole("link", { name: newTabLink(plainSpaces(appCopy.home.owed.pay("Rs. 45,000"))) }),
  ).toHaveAttribute("href", owed.url);

  const payments = await page.evaluate(async () => (await fetch("/api/payments")).json() as Promise<object>);
  await page.route("**/api/payments", (route) => route.fulfill({ json: { ...payments, owed: [owed] } }));
  await page.goto("/profile/payments");
  const toPay = page.getByRole("region", { name: appCopy.home.owed.label });
  await expect(toPay.getByRole("link")).toHaveAttribute("href", owed.url);
  await expect(toPay).toContainText("Rs. 45,000");
  await expect(toPay.getByText(appCopy.includingGst, { exact: true })).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);

  // On a laptop too, the button is beneath what it pays for, whose name stands on one line.
  await page.setViewportSize({ width: 1440, height: 900 });
  const name = await toPay.getByText(owed.product, { exact: true }).boundingBox();
  expect(name?.height).toBeLessThan(30);
});

// An advance is owed before any fit: it is named by the hair system it is towards, and by the day it was sent.
test("Home and Payments name an open advance link by the hair system it is towards", async ({ page }) => {
  const client = fittedClient();
  await logIn(page, client.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  const owed = {
    purpose: "advance",
    visit_id: null,
    date: client.firstFit.date,
    amount: 900_000,
    product: "Mane Man Natural",
    url: "https://rzp.io/i/MMadv957",
  };
  await page.route("**/api/me", (route) => route.fulfill({ json: { ...me, payment_owed: owed } }));
  await page.reload();
  const line = appCopy.home.owed.line(appCopy.home.owed.advanceFor("Mane Man Natural"), "Rs. 9,000");
  const home = page.getByRole("region", { name: appCopy.home.owed.label });
  await expect(home.getByText(line, { exact: true })).toBeVisible();

  const payments = await page.evaluate(async () => (await fetch("/api/payments")).json() as Promise<object>);
  await page.route("**/api/payments", (route) => route.fulfill({ json: { ...payments, owed: [owed] } }));
  await page.goto("/profile/payments");
  const toPay = page.getByRole("region", { name: appCopy.home.owed.label });
  await expect(toPay).toContainText(appCopy.home.owed.advanceFor("Mane Man Natural"));
  await expect(toPay).toContainText("Sent ");
  await expect(toPay).toContainText("Rs. 9,000");
  await expect(toPay.getByText(appCopy.includingGst, { exact: true })).toHaveCount(0);
  await expect(toPay).not.toContainText(appCopy.payments.owed.meta("").trim());
});
