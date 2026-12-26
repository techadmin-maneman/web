// The line a client accepts on Home before we service a patch we did not supply
// (docs/decisions/0406-service-your-own-patch.md), and the way in to booking one. Home's answer is altered on its way,
// as the local database books no such service; what is accepted, and when it is asked, is
// test/worker/booking/own-patch.test.ts's.

import type { Page } from "@playwright/test";
import { todayInIndia } from "../../packages/web-kit/dates.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { saveAddress } from "./booking-fixtures.ts";
import { fittedClient } from "./fitted.ts";
import { continueToPayment, OPEN_TIMES, WHEN_STEP } from "./picking.ts";
import { onTheDay } from "./on-the-day.ts";
import { logIn, signIn } from "./signed-in.ts";
import * as appCopy from "../../apps/app/src/content.ts";

const line = appCopy.home.ownPatch;
const ACCEPT = "**/api/me/own-patch/accept*";

/** Home with a service of their own patch booked; `accepted` answers each reading of it. */
async function homeWith(page: Page, accepted: () => boolean | null): Promise<void> {
  await logIn(page, fittedClient().mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  await page.route("**/api/me", (route) => {
    const said = accepted();
    return route.fulfill({
      json: { ...me, prompt: null, own_patch: said === null ? null : { accepted: said, changed: null } },
    });
  });
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
}

const card = (page: Page) => page.getByRole("region", { name: line.title });
const agree = (page: Page) => card(page).getByRole("button", { name: line.agree });

test("Home with nothing booked offers the service of their own hair patch beneath a consultation, at its own price", async ({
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
  // The service by the name ops gave it.
  await expect(review).toContainText("Service, your own patch");
  await expect(review.getByRole("button", { name: appCopy.booking.pay.pay("Rs. 1,200") })).toBeVisible();
});

interface Bookable {
  readonly booking: { readonly types: string[]; readonly services: { readonly type: string }[] };
}

/** Home as a client with nothing booked reads it, what `change` makes of its answer laid over it. */
async function nothingBooked(page: Page, change: (me: Bookable) => Record<string, unknown>): Promise<void> {
  await signIn(page);
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Bookable>);
  const nothing = { ...me, state: "nothing_booked", consultation: null, next_visit: null, prompt: null, ...change(me) };
  await page.route("**/api/me", (route) => route.fulfill({ json: nothing }));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const ownPatchButton = (page: Page) => page.getByRole("button", { name: appCopy.home.nothing.ownPatch });

test("Home's prompt is the one way to book their own patch's next service", async ({ page }) => {
  const prompt = {
    kind: "next_visit",
    type: "service",
    tier: "own_patch",
    due_on: "2030-09-10",
    date: "2030-09-10",
    window: null,
    replacement_bookable: false,
  };
  await nothingBooked(page, () => ({ prompt }));
  await expect(page.getByRole("button", { name: appCopy.home.nothing.book })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Book/ })).toHaveCount(2);
  await expect(ownPatchButton(page)).toHaveCount(0);
});

test("Home offers our first fit, in a replacement's words, once their own hair patch falls due", async ({ page }) => {
  const prompt = {
    ...{ kind: "next_visit", type: "first_fit", tier: "natural", due_on: "2030-09-01", date: "2030-09-01" },
    ...{ window: null, replacement_bookable: false },
  };
  await nothingBooked(page, ({ booking }) => {
    const [any] = booking.services;
    const fit = { ...any, type: "first_fit", tier: "natural", name: "Mane Man Natural" };
    const own = { ...any, type: "service", tier: "own_patch", name: "Service, your own hair patch" };
    return {
      prompt,
      consulted: null,
      booking: { ...booking, types: ["first_fit", "consultation", "service"], services: [fit, own] },
    };
  });
  await expect(page.getByText("Your replacement is due in September 2030.")).toBeVisible();
  // One way to book the fit, and their own service still beneath; nothing on what a replacement of ours involves.
  await expect(page.getByRole("button", { name: /^Book/ })).toHaveCount(1);
  await expect(ownPatchButton(page)).toBeVisible();
  await expect(page.getByRole("link", { name: appCopy.home.prompt.involves })).toHaveCount(0);
  // The sheet opens on the first fit's own times (test/worker/booking/own-patch-next.test.ts books one).
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/availability");
  await page.getByRole("button", { name: appCopy.home.prompt.bookNext }).click();
  const query = new URL((await asked).url()).searchParams;
  expect([query.get("type"), query.get("tier")]).toEqual(["first_fit", "natural"]);
});

test("Home has the payment link ops sent for the next one, and no other way to book it meanwhile", async ({ page }) => {
  const day = todayInIndia(Date.now() + 3 * 24 * 60 * 60_000);
  const held = {
    type: "service",
    date: day,
    starts_at: `${day}T05:30:00.000Z`,
    amount: 120_000,
    advance: null,
    pay_url: "https://rzp.io/i/made-up",
    open_until: `${day}T01:30:00.000Z`,
  };
  await page.route("**/api/me/held-bookings", (route) => route.fulfill({ json: { held: [held] } }));
  // As the API answers then: no service among what they may book, none prompted for.
  await nothingBooked(page, ({ booking }) => ({
    booking: {
      ...booking,
      types: booking.types.filter((type) => type !== "service"),
      services: booking.services.filter((service) => service.type !== "service"),
      next: null,
    },
  }));
  const { line, pay, thatDay } = appCopy.home.heldBooking;
  await expect(page.getByText(line("service visit", `${plainDay(day)}, 11:00 am`, thatDay("7:00 am")))).toBeVisible();
  await expect(page.getByRole("link", { name: pay("Rs. 1,200") })).toHaveAttribute("href", held.pay_url);
  await expect(ownPatchButton(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Book/ })).toHaveText([appCopy.home.nothing.book]);
  expect(await axeViolations(page)).toEqual([]);
});

// docs/decisions/0432-an-advance-on-the-fit.md: a fit ops book after an advance asks only the balance.
test("Home names the link of a fit held after an advance its balance", async ({ page }) => {
  const day = todayInIndia(Date.now() + 3 * 24 * 60 * 60_000);
  const held = {
    type: "first_fit",
    date: day,
    starts_at: `${day}T04:30:00.000Z`,
    amount: 3_600_000,
    advance: 900_000,
    pay_url: "https://rzp.io/i/made-up",
    open_until: `${day}T01:30:00.000Z`,
  };
  await page.route("**/api/me/held-bookings", (route) => route.fulfill({ json: { held: [held] } }));
  await nothingBooked(page, () => ({ first_fit_held: true }));
  const balance = page.getByRole("link", { name: appCopy.home.heldBooking.payBalance("Rs. 36,000") });
  await expect(balance).toHaveAttribute("href", held.pay_url);
});

/** Home once the consultation is done, their own patch's service and a first fit both theirs to book. */
const consulted = ({ booking }: Bookable): Record<string, unknown> => {
  const [any] = booking.services;
  const fit = { ...any, type: "first_fit", tier: "natural", name: "Mane Man Natural" };
  const own = { ...any, type: "service", tier: "own_patch", name: "Service, your own hair patch" };
  return {
    consulted: { date: "2026-10-08", technician: null, recommended: null },
    booking: { ...booking, types: ["first_fit", "service"], services: [fit, own], next: null },
  };
};

const firstFitButton = (page: Page) => page.getByRole("button", { name: appCopy.home.next.bookFirstFit });

/** A first fit three days on, held until 7:00 am that day on the link ops sent. */
function heldFirstFit() {
  const day = todayInIndia(Date.now() + 3 * 24 * 60 * 60_000);
  const held = {
    type: "first_fit",
    date: day,
    starts_at: `${day}T04:30:00.000Z`,
    amount: 3_540_000,
    advance: null,
    pay_url: "https://rzp.io/i/made-up",
    open_until: `${day}T01:30:00.000Z`,
  };
  const { line, pay, thatDay } = appCopy.home.heldBooking;
  return { held, line: line("first fit", `${plainDay(day)}, 10:00 am`, thatDay("7:00 am")), pay: pay("Rs. 35,400") };
}

test("a held first fit that does not load says so on Home, with Try again in its place", async ({ page }) => {
  const { held, line: said } = heldFirstFit();
  let reads = false;
  await page.route("**/api/me/held-bookings", (route) =>
    reads
      ? route.fulfill({ json: { held: [held] } })
      : route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "r-1" } } }),
  );
  await nothingBooked(page, (me) => ({ ...consulted(me), first_fit_held: true }));
  await expect(page.getByText(appCopy.home.heldBooking.failed)).toBeVisible();
  await expect(firstFitButton(page)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  reads = true;
  await page.getByRole("button", { name: appCopy.errors.retry }).click();
  await expect(page.getByText(said)).toBeVisible();
  await expect(page.getByText(appCopy.home.heldBooking.failed)).toHaveCount(0);
});

test("Try again on Home keeps the keyboard while it reads, and once it has failed again", async ({ page }) => {
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  let pressed = false;
  await page.route("**/api/me/held-bookings", async (route) => {
    if (pressed) await held;
    await route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "r-1" } } });
  });
  await nothingBooked(page, (me) => ({ ...consulted(me), first_fit_held: true }));
  const again = page.getByRole("button", { name: appCopy.errors.retry });
  await expect(again).toBeVisible();
  pressed = true;
  await again.press("Enter");
  const reading = page.getByRole("button", { name: appCopy.home.heldBooking.retrying });
  await expect(reading).toHaveAttribute("aria-busy", "true");
  await expect(reading).toBeFocused();
  letGo(undefined);
  await expect(again).toBeEnabled();
  await expect(again).toBeFocused();
});

for (const still of [true, false]) {
  const to = still ? "the link to pay" : "the page's heading where nothing is held now";
  test(`Try again on Home hands the keyboard on once it has read: ${to}`, async ({ page }) => {
    const { held, pay } = heldFirstFit();
    let reads = false;
    await page.route("**/api/me/held-bookings", (route) =>
      reads
        ? route.fulfill({ json: { held: still ? [held] : [] } })
        : route.fulfill({ status: 503, json: { error: { code: "unavailable", request_id: "r-1" } } }),
    );
    await nothingBooked(page, (me) => ({ ...consulted(me), first_fit_held: true }));
    const again = page.getByRole("button", { name: appCopy.errors.retry });
    await expect(again).toBeVisible();
    reads = true;
    await again.press("Enter");
    await expect(again).toHaveCount(0);
    const next = still ? page.getByRole("link", { name: pay }) : page.getByRole("heading", { level: 1 });
    await expect(next).toBeFocused();
  });
}

test("a first fit held is the one next step on Home and Visits, never offered again beside it", async ({ page }) => {
  const { held, line: said, pay } = heldFirstFit();
  await page.route("**/api/me/held-bookings", (route) => route.fulfill({ json: { held: [held] } }));
  await nothingBooked(page, (me) => ({ ...consulted(me), first_fit_held: true }));
  await expect(page.getByText(said)).toBeVisible();
  await expect(page.getByRole("link", { name: pay })).toHaveAttribute("href", held.pay_url);
  await expect(firstFitButton(page)).toHaveCount(0);
  await expect(ownPatchButton(page)).toBeVisible();

  await page.getByRole("link", { name: appCopy.visits.title, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.visits.title })).toBeVisible();
  await expect(page.getByText(said)).toBeVisible();
  await expect(page.getByRole("link", { name: pay })).toHaveAttribute("href", held.pay_url);
  await expect(page.getByText(appCopy.visits.none)).toHaveCount(0);
  await expect(firstFitButton(page)).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});

test("Home's prompt offers no first fit in place of their own hair patch while one is held", async ({ page }) => {
  const { held, line: said } = heldFirstFit();
  await page.route("**/api/me/held-bookings", (route) => route.fulfill({ json: { held: [held] } }));
  const prompt = {
    ...{ kind: "next_visit", type: "first_fit", tier: "natural", due_on: "2030-09-01", date: "2030-09-01" },
    ...{ window: null, replacement_bookable: false },
  };
  await nothingBooked(page, (me) => ({ ...consulted(me), consulted: null, prompt, first_fit_held: true }));
  await expect(page.getByText(said)).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.home.prompt.bookNext })).toHaveCount(0);
  await expect(firstFitButton(page)).toHaveCount(0);
});

test("Visits says nothing is booked once the first fit it was told of is held no more", async ({ page }) => {
  await page.route("**/api/me/held-bookings", (route) => route.fulfill({ json: { held: [] } }));
  await nothingBooked(page, (me) => ({ ...consulted(me), first_fit_held: true }));
  // It ran out since: where they stand is read again, and the first fit is offered again.
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Bookable>);
  await page.route("**/api/me", (route) => route.fulfill({ json: { ...me, first_fit_held: false } }));
  await page.getByRole("link", { name: appCopy.visits.title, exact: true }).click();
  await expect(page.getByText(appCopy.visits.none)).toBeVisible();
  await expect(firstFitButton(page)).toBeVisible();
});

test("Visits offers to try again where the held first fit cannot be read", async ({ page }) => {
  const { held, line: said } = heldFirstFit();
  let fails = true;
  await page.route("**/api/me/held-bookings", (route) =>
    fails ? route.abort() : route.fulfill({ json: { held: [held] } }),
  );
  await nothingBooked(page, (me) => ({ ...consulted(me), first_fit_held: true }));
  await page.getByRole("link", { name: appCopy.visits.title, exact: true }).click();
  const again = page.getByRole("button", { name: /try again/i });
  await expect(again).toBeVisible();
  fails = false;
  await again.click();
  await expect(page.getByText(said)).toBeVisible();
});

test("Home offers it beneath the first fit too, once the consultation is done", async ({ page }) => {
  await nothingBooked(page, consulted);
  const card = page.getByRole("region", { name: appCopy.home.consulted.label });
  await expect(card.getByRole("button", { name: appCopy.home.next.bookFirstFit })).toBeVisible();
  await expect(card.getByRole("button", { name: appCopy.home.nothing.ownPatch })).toBeVisible();
  // Visits makes the same offer while none is held.
  await page.getByRole("link", { name: appCopy.visits.title, exact: true }).click();
  await expect(page.getByText(appCopy.visits.none)).toBeVisible();
  await expect(firstFitButton(page)).toBeVisible();
});

test("Home asks for the line on their own patch once, beneath the visit it is for", async ({ page }) => {
  let accepted = false;
  const sent: unknown[] = [];
  await homeWith(page, () => accepted);
  await page.route(ACCEPT, (route) => {
    sent.push(new URL(route.request().url()).searchParams.get("wording"));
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
  expect(sent).toEqual([line.wording]);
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

test("Home asks for it first once the technician is waiting, and goes back to the visit once accepted", async ({
  page,
}) => {
  await onTheDay(page, (visit) => ({ ...visit, type: "service", stage: "in_progress", step: null }));
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, own_patch: { accepted: false, changed: null } } }),
  );
  await page.reload();
  const visit = page.getByRole("region", { name: appCopy.live.today });
  await expect(visit).toContainText(line.title);
  await expect(visit).toContainText(line.line);
  await expect(page.getByRole("button", { name: line.agree })).toHaveCount(1);
  await expect(page.getByText(appCopy.live.inProgress)).toHaveCount(0);
  // On the first screen of a phone, above the tabs.
  await expect(visit.getByRole("button", { name: line.agree })).toBeInViewport({ ratio: 1 });
  expect(await axeViolations(page)).toEqual([]);

  // With no signal the screen's own line says so, and a tap that failed is not said beside it.
  await page.route(ACCEPT, (route) => route.abort());
  await visit.getByRole("button", { name: line.agree }).click();
  await expect(visit.getByRole("alert")).toHaveText(line.failed);
  await page.context().setOffline(true);
  await expect(visit.getByRole("alert")).toHaveCount(0);
  await expect(visit.getByRole("button", { name: line.agree })).toBeDisabled();
  await page.context().setOffline(false);
  await expect(visit.getByRole("button", { name: line.agree })).toBeEnabled();

  // Accepted, it goes at once, though Home cannot be read again.
  await page.unroute(ACCEPT);
  await page.route(ACCEPT, (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/me", (route) => route.abort());
  await visit.getByRole("button", { name: line.agree }).click();
  await expect(visit).toContainText(appCopy.live.inProgress);
  await expect(page.getByRole("button", { name: line.agree })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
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

const LINK = "https://rzp.io/i/made";
interface Changed {
  readonly accepted: boolean;
  readonly payment?: "to_pay" | "no_link" | "paid" | "free";
  readonly minutes?: number;
  /** In paise; 0 where a free service visit or a code covers it. */
  readonly price?: number;
}

/** Home as a demo was changed into the service at the visit, as `standing` says it each time Home is read. */
async function changedDemo(page: Page, standing: () => Changed, stage = "in_progress") {
  const visit = await onTheDay(page, (booked) => ({ ...booked, type: "service", stage, step: null }));
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<Record<string, unknown>>);
  await page.route("**/api/me", (route) => {
    const { accepted, payment = "no_link", minutes = 60, price = 120000 } = standing();
    const changed = { price, minutes, payment, url: payment === "to_pay" ? LINK : null };
    return route.fulfill({ json: { ...me, own_patch: { accepted, changed } } });
  });
  await page.reload();
  const today = page.getByRole("region", { name: appCopy.live.today });
  await expect(today).toBeVisible();
  const technician = (visit.technician as { name: string } | null)?.name.split(" ")[0] ?? appCopy.live.yourTechnician;
  return { today, technician };
}

const payLink = (page: Page) => page.getByRole("link", { name: line.pay("Rs. 1,200") });

test("a demo changed into the service: they agree to its price with the line, then pay where they agreed", async ({
  page,
}) => {
  let standing: Changed = { accepted: false };
  const sent: Record<string, string>[] = [];
  const { today, technician } = await changedDemo(page, () => standing);
  await expect(today).toContainText(line.now(60, "Rs. 1,200"));
  await expect(today).toContainText(line.line);
  await expect(payLink(page)).toHaveCount(0);
  await expect(today.getByRole("button", { name: line.agree })).toBeInViewport({ ratio: 1 });
  expect(await axeViolations(page)).toEqual([]);

  // One that does not go through leaves the price and the line to agree to.
  await page.route(ACCEPT, (route) => route.abort());
  await today.getByRole("button", { name: line.agree }).click();
  await expect(today.getByRole("alert")).toHaveText(line.failed);
  await expect(today).toContainText(line.now(60, "Rs. 1,200"));

  await page.unroute(ACCEPT);
  await page.route(ACCEPT, (route) => {
    sent.push(Object.fromEntries(new URL(route.request().url()).searchParams));
    standing = { accepted: true, payment: "to_pay" };
    return route.fulfill({ status: 204 });
  });
  await today.getByRole("button", { name: line.agree }).dblclick();
  await expect(today).toContainText(appCopy.live.inProgress);
  await expect(today).toContainText(line.sent);
  await expect(payLink(page)).toHaveAttribute("href", LINK);
  await expect(payLink(page)).toHaveAttribute("target", "_blank");
  expect(sent).toEqual([{ wording: line.wording, price: "120000" }]);
  expect(await axeViolations(page)).toEqual([]);

  // Paid, it says so while the technician is at it.
  standing = { accepted: true, payment: "paid" };
  await page.reload();
  await expect(today).toContainText(line.paid(technician));
  await expect(payLink(page)).toHaveCount(0);
});

test("a changed demo's price agreed to says nothing of paying until Home is read again", async ({ page }) => {
  const { today } = await changedDemo(page, () => ({ accepted: false, minutes: 90 }));
  await expect(today).toContainText(line.now(90, "Rs. 1,200"));
  await page.route(ACCEPT, (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/me", (route) => route.abort());
  await today.getByRole("button", { name: line.agree }).click();
  await expect(today).toContainText(appCopy.live.inProgress);
  await expect(page.getByRole("button", { name: line.agree })).toHaveCount(0);
  await expect(payLink(page)).toHaveCount(0);
  await expect(today).not.toContainText(line.noLink("Rs. 1,200"));
});

test("a changed demo with no link to pay by says we settle it", async ({ page }) => {
  const { today } = await changedDemo(page, () => ({ accepted: true, payment: "no_link" }));
  await expect(today).toContainText(line.noLink("Rs. 1,200"));
  await expect(payLink(page)).toHaveCount(0);
});

test("a changed demo being closed shows its link to pay by, and nothing where there is none", async ({ page }) => {
  let standing: Changed = { accepted: true, payment: "no_link" };
  const { today } = await changedDemo(page, () => standing, "closing");
  await expect(today).toContainText(appCopy.live.closing);
  await expect(today).not.toContainText(line.noLink("Rs. 1,200"));
  standing = { accepted: true, payment: "to_pay" };
  await page.reload();
  await expect(today).toContainText(appCopy.live.closing);
  await expect(payLink(page)).toHaveAttribute("href", LINK);
});

test("a changed demo with nothing to pay: they agree with the line, and no link follows", async ({ page }) => {
  let standing: Changed = { accepted: false, price: 0 };
  const sent: Record<string, string>[] = [];
  const { today, technician } = await changedDemo(page, () => standing);
  await expect(today).toContainText(line.nowFree(60));
  await expect(today).not.toContainText("Rs. 0");
  await page.route(ACCEPT, (route) => {
    sent.push(Object.fromEntries(new URL(route.request().url()).searchParams));
    standing = { accepted: true, payment: "free", price: 0 };
    return route.fulfill({ status: 204 });
  });
  await today.getByRole("button", { name: line.agree }).click();
  await expect(today).toContainText(line.free(technician));
  await expect(page.getByRole("link", { name: line.pay("Rs. 0") })).toHaveCount(0);
  await expect(today).not.toContainText(line.noLink("Rs. 0"));
  expect(sent).toEqual([{ wording: line.wording, price: "0" }]);
  expect(await axeViolations(page)).toEqual([]);
});
