// The next visit, offered in the app and booked by the client (docs/decisions/0086-the-next-visit-is-offered.md):
// Home's prompt in its order, the booking sheet opened on today with the day offered marked and at a tap, a fitted
// client's choice of a service or a replacement, and the page on what a replacement involves, which replaces the
// WhatsApp hand-off. Against the local mm-api, with the clients of e2e/app/next-visit.ts, who only read: nothing
// is held for them here.

import type { Page } from "@playwright/test";
import { clockOf, listMonth, weekdayDate, yearInIndia } from "../../packages/web-kit/dates.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { indiaDate } from "../../src/lib/india-time.ts";
import { expect, test } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { firstFitDay, nextVisitClients } from "./next-visit.ts";
import { logIn } from "./signed-in.ts";
import { CHOSEN_DAY, CHOSEN_TIME, dayNamed } from "./picking.ts";
import * as appCopy from "../../apps/app/src/content.ts";
import { PORTS } from "../../scripts/lib/local-stack.ts";

async function accessible(page: Page): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
}

/** India's day `days` after `date`, both YYYY-MM-DD; before it where `days` is below nought. */
const daysAfter = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The service the windows are for, as the local mm-api's standard one. */
const SERVICE = { tier: "standard", name: "Service visit", minutes: 90 };

/** Every half hour a day offers, from 9:00 am to 7:30 pm, India's clock, each open. */
const startsOn = (date: string) =>
  Array.from({ length: 22 }, (_, index) => {
    const minutes = 9 * 60 + index * 30;
    const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const startsAt = new Date(`${date}T${time}:00+05:30`);
    return {
      time,
      starts_at: startsAt.toISOString(),
      arrives_by: new Date(startsAt.getTime() + 30 * 60_000).toISOString(),
      open: true,
      change_charged: false,
      recommended: false,
    };
  });

/** India's day today. */
const today = () => indiaDate(new Date());

/**
 * The sheet's days, a fortnight from the day asked for and never before today, as the API gives them, with every
 * window open, so the day and window offered are free whatever the other tests hold on them. It is answered in the
 * API's place, since only the browser resolves app.localhost; the API's own days are test/worker/booking/next-visit.test.ts's.
 * Returns what the sheet asked for.
 */
async function everyWindowOpen(page: Page): Promise<URL[]> {
  const asked: URL[] = [];
  await page.route(
    (url) => url.pathname === "/api/availability",
    (route) => {
      const url = new URL(route.request().url());
      asked.push(url);
      const from = url.searchParams.get("from");
      const type = url.searchParams.get("type");
      // A first fit opens tomorrow; every other kind today.
      const first = type === "first_fit" ? daysAfter(today(), 1) : today();
      const start = from === null || from < first ? first : from;
      const price = { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 };
      const days = Array.from({ length: 14 }, (_, index) => ({
        date: daysAfter(start, index),
        price,
        windows: [
          { window: "morning", start: "09:00", end: "12:00", open: true, change_charged: false },
          { window: "afternoon", start: "12:00", end: "16:00", open: true, change_charged: false },
          { window: "evening", start: "16:00", end: "20:00", open: true, change_charged: false },
        ],
        starts: startsOn(daysAfter(start, index)),
      }));
      const last = daysAfter(today(), 45);
      return route.fulfill({
        json: { type, service: SERVICE, price, add_ons: [], change_notice_hours: 24, opens: first, last, days },
      });
    },
  );
  return asked;
}

test("Home offers the next service on the day it falls due, and the sheet opens on today with that day at a tap", async ({
  page,
}) => {
  const { due } = nextVisitClients();
  const asked = await everyWindowOpen(page);
  await logIn(page, due.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
  // Nothing is booked, so the prompt is the next service's, not the address or the invoice.
  await expect(
    page.getByText(`Your next service visit is due on ${plainDay(due.date)}, in the morning.`),
  ).toBeVisible();
  // One way to book on Home: the prompt's. This client has no piece, so no replacement is offered beside it.
  await expect(page.getByRole("button", { name: appCopy.home.prompt.bookNext })).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.home.next.book })).toHaveCount(0);
  await expect(page.getByRole("button", { name: appCopy.home.next.orReplacement })).toHaveCount(0);
  await accessible(page);

  await page.getByRole("button", { name: appCopy.home.prompt.bookNext }).click();
  const when = page.getByRole("dialog", { name: appCopy.booking.when.title });
  // The strip opens on today, its first open day chosen with no time, and the due day marked
  // (docs/decisions/0430-book-from-today.md).
  await expect(when.locator(CHOSEN_DAY)).toHaveAccessibleName(dayNamed(weekdayDate(today())));
  expect(asked[0]?.searchParams.get("type")).toBe("service");
  expect(asked[0]?.searchParams.get("from")).toBeNull();
  await expect(when.locator(CHOSEN_TIME)).toHaveCount(0);
  await expect(
    when.getByRole("radio", { name: `${weekdayDate(due.date)}, ${appCopy.booking.when.due}` }),
  ).toBeVisible();
  await expect(when.getByText(/\d+ (left|open)/)).toHaveCount(0);
  await accessible(page);
  // Choose on the due day's row picks the first start of the morning offered.
  const firstMorning = clockOf(startsOn(due.date)[0]?.starts_at ?? "");
  const { at, chooseAt } = appCopy.booking.when;
  await when.getByRole("button", { name: chooseAt(at(plainDay(due.date), firstMorning)) }).click();
  await expect(when.locator(CHOSEN_DAY)).toHaveAccessibleName(dayNamed(weekdayDate(due.date)));
  await expect(when.locator(CHOSEN_TIME)).toHaveAccessibleName("9:00 am");
  await expect(when.getByRole("button", { name: appCopy.booking.when.continue, exact: true })).toBeEnabled();
  await when.getByRole("button", { name: appCopy.booking.close }).click();
  await expect(when).toHaveCount(0);
});

test("Home offers the replacement beside the next service once the API says it may be booked", async ({ page }) => {
  const { due } = nextVisitClients();
  const asked = await everyWindowOpen(page);
  await logIn(page, due.mobile);
  await expect(page.getByRole("button", { name: appCopy.home.prompt.bookNext })).toBeVisible();
  // This client has no piece, so the API's answer is altered on its way.
  const me = await page.evaluate(async () => (await fetch("/api/me")).json() as Promise<{ prompt: object }>);
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, prompt: { ...me.prompt, replacement_bookable: true } } }),
  );
  await page.reload();
  await page.getByRole("button", { name: appCopy.home.next.orReplacement }).click();
  await expect(page.getByRole("dialog", { name: appCopy.booking.when.titleDate })).toBeVisible();
  expect(asked.at(-1)?.searchParams.get("type")).toBe("replacement");
});

test("Visits lets a fitted client book a service or a replacement, each in its own sheet", async ({ page }) => {
  const { due } = nextVisitClients();
  const asked = await everyWindowOpen(page);
  await logIn(page, due.mobile);
  await expect(page.getByRole("button", { name: appCopy.home.prompt.bookNext })).toBeVisible();
  // This client has no hair system falling due, so the API offers no replacement: its answer is altered on its way.
  const me = await page.evaluate(
    async () => (await fetch("/api/me")).json() as Promise<{ booking: { types: string[] } }>,
  );
  await page.route("**/api/me", (route) =>
    route.fulfill({ json: { ...me, booking: { ...me.booking, types: [...me.booking.types, "replacement"] } } }),
  );
  await page.reload();
  await page.getByRole("navigation").getByRole("link", { name: appCopy.visits.title }).click();
  await expect(page.getByRole("heading", { level: 1, name: appCopy.visits.title })).toBeVisible();
  await page.getByRole("button", { name: appCopy.home.next.orReplacement }).click();
  await expect(page.getByRole("dialog", { name: appCopy.booking.when.titleDate })).toBeVisible();
  expect(asked.at(-1)?.searchParams.get("type")).toBe("replacement");
  await page.getByRole("dialog").getByRole("button", { name: appCopy.booking.close }).click();

  await page.getByRole("button", { name: appCopy.home.next.book }).click();
  const when = page.getByRole("dialog", { name: appCopy.booking.when.title });
  await expect(when.locator(CHOSEN_DAY)).toHaveAccessibleName(dayNamed(weekdayDate(today())));
  expect(asked.at(-1)?.searchParams.get("type")).toBe("service");
});

test("Home offers the replacement where the piece falls due first, and a page says what it involves", async ({
  page,
}) => {
  const { replacement } = nextVisitClients();
  const asked = await everyWindowOpen(page);
  await logIn(page, replacement.mobile);
  // Offered on the piece's own day, said as its month, and in no window: the last visit was an evening's, which a
  // replacement cannot take.
  const month = listMonth(replacement.date.slice(0, 7), yearInIndia(Date.now()));
  await expect(page.getByText(`Your replacement is due in ${month}.`)).toBeVisible();
  // One way to book on Home: the prompt's, with the replacement in the service's place.
  await expect(page.getByRole("button", { name: appCopy.home.prompt.bookNext })).toBeVisible();
  await expect(page.getByRole("button", { name: appCopy.home.next.bookReplacement })).toHaveCount(0);
  await expect(page.getByRole("button", { name: appCopy.home.next.orService })).toHaveCount(0);

  // No WhatsApp: the app's own page.
  const involves = page.getByRole("link", { name: appCopy.home.prompt.involves });
  await expect(involves).toHaveAttribute("href", "/hair-patch");
  await involves.click();
  // Your hair system, where what a replacement involves is said beneath the one worn.
  await expect(page.getByRole("heading", { level: 1, name: appCopy.titles.hairSystem })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: appCopy.replacement.title })).toBeVisible();
  await expect(page.getByText(appCopy.replacement.lines[0])).toBeVisible();
  await expect(page).toHaveTitle(/^Your hair patch · Mane Man$/);
  await accessible(page);

  await page.getByRole("button", { name: appCopy.home.prompt.bookReplacement }).click();
  // Every replacement on sale is offered first, to keep or change (ADR 0253), opening on the one Home offers.
  const tiers = page.getByRole("dialog", { name: appCopy.booking.tier.head });
  await expect(tiers.getByRole("radio", { checked: true })).toHaveCount(1);
  await tiers.getByRole("button", { name: appCopy.booking.tier.next }).click();
  const when = page.getByRole("dialog", { name: appCopy.booking.when.titleDate });
  await expect(when.locator(CHOSEN_DAY)).toHaveAccessibleName(dayNamed(weekdayDate(today())));
  expect(asked.at(-1)?.searchParams.get("type")).toBe("replacement");
  // No window is offered: the client chooses a time.
  await expect(when.locator(CHOSEN_TIME)).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: appCopy.booking.close }).click();

  await page.getByRole("link", { name: appCopy.profile.back }).click();
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.next.label })).toBeVisible();
});

// A client holding free service visits was offered only the paid replacement on Home.
test("Home offers a free service visit beside a replacement due first, to a client holding some", async ({ page }) => {
  const { replacement } = nextVisitClients();
  await everyWindowOpen(page);
  await page.route("**/api/me", async (route) => {
    const answer = await route.fetch({
      url: `http://127.0.0.1:${String(PORTS.app)}/api/me`,
      headers: { ...route.request().headers(), host: `app.localhost:${String(PORTS.app)}` },
    });
    if (!answer.ok()) return route.fulfill({ response: answer });
    const me = (await answer.json()) as Record<string, unknown>;
    const credits = { visits: 2, earliest_expiry: null, expiring_visits: 2 };
    await route.fulfill({ response: answer, json: { ...me, credits } });
  });
  await logIn(page, replacement.mobile);
  await expect(page.getByRole("button", { name: appCopy.home.next.useCredit })).toBeVisible();
});

test("Home recaps the consultation, and offers the first fit as the hair system recommended, in its window", async ({
  page,
}) => {
  const { firstFit } = nextVisitClients();
  const asked = await everyWindowOpen(page);
  await logIn(page, firstFit.mobile);
  await expect(page.getByRole("heading", { level: 2, name: appCopy.home.consulted.label })).toBeVisible();
  await expect(page.getByText(`${plainDay(firstFit.consulted)} · Imran`)).toBeVisible();
  await expect(page.getByText("Imran recommends Mane Man Essential.")).toBeVisible();
  // The first fit is Home's card, and never a prompt beneath it.
  await expect(page.getByText(/^Your next .* is due on/)).toHaveCount(0);
  await accessible(page);

  await page.getByRole("button", { name: appCopy.home.next.bookFirstFit }).click();
  const when = page.getByRole("dialog", { name: appCopy.booking.when.titleDate });
  await expect(when.locator(CHOSEN_DAY)).toHaveAccessibleName(dayNamed(weekdayDate(firstFitDay())));
  expect(asked[0]?.searchParams.get("type")).toBe("first_fit");
  expect(asked[0]?.searchParams.get("tier")).toBe("essential");
  // The afternoon offered, at its first start.
  await expect(when.locator(CHOSEN_TIME)).toHaveAccessibleName("12:00 pm");
});
