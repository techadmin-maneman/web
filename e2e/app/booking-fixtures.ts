// What the app's booking tests share (booking*.e2e.ts): a client's profile and what they have agreed to, a hold the
// API answers, the sheet opened and walked to its pay step, and the prices it shows.

import { test, type Page } from "@playwright/test";
import { PORTS } from "../../scripts/lib/local-stack.ts";
import { WINDOW_TIMES } from "../../src/config/scheduling.ts";
import { expect } from "../support.ts";
import { axeViolations } from "../a11y.ts";
import { bookerClient } from "./booker.ts";
import { continueToPayment, OPEN_DAYS } from "./picking.ts";
import { logIn } from "./signed-in.ts";
import { titles, home, booking, withGst } from "../../apps/app/src/content.ts";
import { priceFigures } from "../../apps/app/src/lib/money.ts";
import { LOCAL_PRICES, PRICE } from "../prices.ts";

/** A first fit and its late fee once GST applies, as it will in production (on staging GST is nothing). */
export const FIRST_FIT = { amount_ex_gst: 3000000, amount: 3540000, gst_percent: 18 };

export const LATE_FEE = { amount_ex_gst: 400000, amount: 472000, gst_percent: 18 };

/** The pay step's button for a service visit. */
export const PAY_SERVICE = booking.pay.pay(PRICE.service);
/** The box a new booking asks the client to tick, by its whole line. */
export const AGREE_TERMS = Object.values(booking.pay.agree).join("");

const LATE_FEE_FIGURES = priceFigures(LATE_FEE);

/** The late fee's line, as the pay step writes it, under the notice the hold is sold with. */
export const LATE_FEE_LINE = `${booking.lateFee.costs(withGst(LATE_FEE_FIGURES.amount), 24)}${booking.lateFee.split(LATE_FEE_FIGURES.split ?? "")}${booking.lateFee.rest}`;

/** What the pay step says a change costs once the visit is already inside its notice, and the fee applies. */
export const INSIDE_NOTICE_LATE_FEE = `${booking.pay.insideNotice.lateFee(24, withGst(LATE_FEE_FIGURES.amount))}${booking.lateFee.split(LATE_FEE_FIGURES.split ?? "")}.`;

/** The pay step's promise for a visit ahead of its notice, and for one already inside it, whose payment is kept. */
export const FREE_UNTIL = /^Free until .+\. Charged after that\.$/;

export type Hold = Record<string, unknown>;

/**
 * Passes one of the local mm-api's answers through, changed by `change`; `ask` changes the question first, where the
 * local mm-api would refuse the page's own. Only the browser resolves app.localhost, so the answer is fetched from
 * the app's server by its address, on the app's own host.
 */
export async function passedThrough(
  page: Page,
  url: string | RegExp,
  change: (answer: never, asked: URL) => unknown,
  ask: (asked: URL) => URL = (asked) => asked,
) {
  await page.route(url, async (route) => {
    const asked = new URL(route.request().url());
    const sent = ask(new URL(asked));
    const answer = await route.fetch({
      url: `http://127.0.0.1:${String(PORTS.app)}${sent.pathname}${sent.search}`,
      headers: { ...route.request().headers(), host: `app.localhost:${String(PORTS.app)}` },
    });
    await route.fulfill({ response: answer, json: change((await answer.json()) as never, asked) });
  });
}

/** Opens the booking sheet from Visits. */
export async function openSheet(page: Page): Promise<void> {
  await logIn(page, bookerClient().mobile);
  await page.getByRole("navigation").getByRole("link", { name: titles.visits }).click();
  await page.getByRole("button", { name: home.next.book }).click();
}

/**
 * Logs in and picks a free day of this worker's own, its times beneath it. Each worker runs one test at a time, so a
 * day of its own is one no other test is booking at the same moment. None is the first free day, tomorrow at the
 * soonest, so every time on it is more than a day away, whatever the time the test runs.
 */
export async function toWindows(page: Page): Promise<void> {
  await openSheet(page);
  const sheet = page.getByRole("dialog", { name: booking.when.title });
  // The sheet asks the API for the services and the free days first; a busy machine can leave it "Loading" past the
  // five seconds an expectation waits by default.
  await expect(sheet.getByText(booking.step(1, 2))).toBeAttached({ timeout: 30_000 });
  const free = sheet.locator(OPEN_DAYS);
  const days = await free.count();
  await free.nth(Math.min(days - 1, 1 + test.info().parallelIndex)).click();
}

export async function toPayment(page: Page): Promise<void> {
  await toWindows(page);
  await continueToPayment(page);
}

export const PHOTOS = ["photos_own_record", "photos_referral_cards"];

export const PURPOSES = [...PHOTOS, "photos_marketing", "whatsapp_visits", "whatsapp_launches"];

export const ADDRESS = {
  line1: "House 4417, Tower C",
  line2: null,
  locality: "Sector 65",
  city: "Gurgaon",
  pincode: "122018",
  access_notes: null,
  building: null,
  flat: null,
  floor: null,
  tower: null,
  landmark: null,
  place_id: null,
};

export interface Standing {
  /** They said yes to WhatsApp about their visits; left out, they were never asked. */
  readonly reminders?: boolean;
  /** Photograph purposes never decided on; the others are given, as the booking client's are. */
  readonly undecided?: readonly string[];
  /** An address is saved; without one, the sheet asks for it first. */
  readonly address?: boolean;
}

/** The profile the sheet reads, for a client standing as `standing` says. */
export function profileOf({ reminders = false, undecided = [], address = true }: Standing) {
  const at = new Date().toISOString();
  const consents = PURPOSES.map((purpose) => {
    const given = purpose === "whatsapp_visits" ? reminders : PHOTOS.includes(purpose) && !undecided.includes(purpose);
    return { purpose, granted: given, since: given ? at : null };
  });
  const answer = { name: "Rohit Malhotra", mobile: "+91 98xxx x4417", consents };
  const rest = {
    care_person: null,
    care_hours: { opens: 9, closes: 21, opens_minute: 540, closes_minute: 1260, first_reply: 60 },
    address_given_to_ops: null,
    address_pinned: true,
    number_change: null,
    number_change_decided: null,
    deletion: null,
    deletion_rejected: null,
    grievances: [],
  };
  return { ...answer, address: address ? ADDRESS : null, ...rest };
}

/**
 * The client's profile as the sheet reads it. The booking client is shared by every test here, so each says what
 * it needs rather than depending on another's switch. Only the browser resolves app.localhost, so the profile is
 * answered whole rather than fetched and changed.
 */
export async function profileAs(page: Page, standing: Standing): Promise<void> {
  await page.route("**/api/profile", (route) => route.fulfill({ json: profileOf(standing) }));
}

/**
 * A hold for the day and window the sheet asked for, on `terms` of the test's choosing: a first fit, or one a
 * credit covers. It is answered in the API's place, so nothing is held; returns the hold as the page received it.
 */
export async function holdAs(page: Page, terms: Hold): Promise<() => Hold> {
  let last: Hold = {};
  await page.route("**/api/holds", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const asked = route.request().postDataJSON() as { type: string; date: string; starts_at: string };
    const now = Date.now();
    const startsAt = new Date(asked.starts_at);
    // The window the start falls in, by the day's times in code: before noon the morning, before 4 the afternoon.
    const indiaHour = (startsAt.getUTCHours() * 60 + startsAt.getUTCMinutes() + 330) / 60;
    const window = indiaHour < 12 ? "morning" : indiaHour < 16 ? "afternoon" : "evening";
    last = {
      id: crypto.randomUUID(),
      type: asked.type,
      one_visit: false,
      service: { tier: "standard", name: "Service visit", minutes: 90 },
      date: asked.date,
      window,
      hours: WINDOW_TIMES[window],
      starts_at: startsAt.toISOString(),
      ends_at: new Date(startsAt.getTime() + 90 * 60_000).toISOString(),
      arrives_by: new Date(startsAt.getTime() + 30 * 60_000).toISOString(),
      technician: { name: "Imran Qureshi", initials: "IQ" },
      price: { amount_ex_gst: LOCAL_PRICES.service, amount: LOCAL_PRICES.service, gst_percent: 0 },
      list_parts: null,
      total: LOCAL_PRICES.service,
      advance: null,
      advance_paid_on: null,
      late_fee: null,
      free_until: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
      change_notice_hours: 24,
      late_change_charge: "visit",
      expires_at: new Date(now + 10 * 60 * 1000).toISOString(),
      pay_by: new Date(now + 12 * 60 * 1000).toISOString(),
      state: "held",
      paid: false,
      told: true,
      under_way: false,
      visit_id: null,
      moves_visit_id: null,
      move_kind: null,
      credit: null,
      discount: null,
      add_ons: [],
      ...(terms.price === undefined ? {} : { total: (terms.price as { amount: number }).amount }),
      ...terms,
    };
    return route.fulfill({ status: 201, json: last });
  });
  return () => last;
}

/** axe on the page as it stands, against WCAG 2.2 AA. */
export async function scanOf(page: Page): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
}

const SAVED_ADDRESS = {
  line1: "House 22, Block D",
  line2: null,
  locality: "Sector 65",
  city: "Gurgaon",
  pincode: "122018",
  access_notes: null,
  flat: "22",
};

/** Saves the signed-in client an address, which a booking asks for first. */
export async function saveAddress(page: Page): Promise<void> {
  const saved = await page.evaluate(async (address) => {
    const headers = { "Content-Type": "application/json" };
    return (await fetch("/api/profile/address", { method: "PATCH", headers, body: JSON.stringify(address) })).status;
  }, SAVED_ADDRESS);
  expect(saved).toBe(200);
}
