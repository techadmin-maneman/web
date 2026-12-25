// The site's booking page's mocked answers and its steps, for ./book.e2e.ts, ./book-number.e2e.ts,
// ./book-invites.e2e.ts and ./book-errors.e2e.ts.

import type { Page, Request } from "@playwright/test";
import { fillAddress } from "./address-form.ts";
import * as siteCopy from "../site/src/content/site.ts";
import * as referralCopy from "../site/src/content/referral.ts";
import { analyticsEvents, enterNumberCode, expect, fakeTurnstile, mockNumberCode, visit } from "./support.ts";

export const SERVED = { pincode: "122018", served: true, area: "Sector 65", city: "Gurgaon", own_patch_sold: true };
export const UNSERVED = { pincode: "400050", served: false, area: "Bandra", city: "Mumbai", own_patch_sold: false };

/** The key PostHog measures a proved number's owner under, as a booking or a claim answers it. */
export const PERSON_KEY = "0123456789abcdef0123456789abcdef";

export const BOOKED = {
  state: "booked",
  date: "2026-09-25",
  window: "morning",
  hours: { start: "09:00", end: "12:00" },
  starts_at: null,
  arrives_by: null,
  area: SERVED.area,
  credits: false,
  invite: "unknown",
  one_visit: false,
  pay_url: null,
  hold_id: null,
  discount_code: null,
  questions: null,
  person_key: PERSON_KEY,
};

const { discount_code: _code, pay_url: _link, hold_id: _hold, ...onInvite } = BOOKED;
/** The same on an invite's page, which takes no discount code and nothing paid for by link. */
export const BOOKED_ON_INVITE = onInvite;

export const CODE = "RM4K7P";
export const INVITE = {
  state: "valid",
  referrer_first_name: "Rohit",
  partner: null,
  friend_visits: null,
  discount: null,
  card: { state: "house", version: 1 },
};

export type Answer = { status: number; body: unknown };

/** The form's question: which days and starts can be booked. */
export const OPEN_WINDOWS = /\/api\/availability\/public\?/;
/** The page's clock for the tests that answer it: the strip opens on Saturday 3 October, as the answers do. */
export const NOON_2_OCTOBER = new Date("2026-10-02T06:30:00Z");
export const ALL_OPEN = { morning: true, afternoon: true, evening: true };
/** Each window's hours, as ops set them by default. */
export const HOURS = {
  morning: { start: "09:00", end: "12:00" },
  afternoon: { start: "12:00", end: "16:00" },
  evening: { start: "16:00", end: "20:00" },
};
export const FULL = { morning: false, afternoon: false, evening: false };
export type Windows = typeof ALL_OPEN;

/** Two starts in each window, as the form names them: the day's first is 9:00 am. */
const STARTS = [
  { time: "09:00", utc: "03:30", window: "morning" },
  { time: "10:30", utc: "05:00", window: "morning" },
  { time: "12:30", utc: "07:00", window: "afternoon" },
  { time: "14:00", utc: "08:30", window: "afternoon" },
  { time: "16:30", utc: "11:00", window: "evening" },
  { time: "18:00", utc: "12:30", window: "evening" },
] as const;

/**
 * Fourteen days from Saturday 3 October 2026: the windows given for a day, else `otherwise`, each with its starts, and
 * nothing paid to book.
 */
export function openDays(given: Record<string, Windows> = {}, otherwise: Windows = ALL_OPEN, from = "2026-10-03") {
  return Array.from({ length: 14 }, (_, index) => {
    const date = new Date(Date.parse(from) + index * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const windows = given[date] ?? otherwise;
    const starts = STARTS.map(({ time, utc, window }) => ({
      time,
      starts_at: `${date}T${utc}:00.000Z`,
      open: windows[window],
    }));
    return { date, windows, hours: HOURS, starts, price: null as number | null };
  });
}

/**
 * Answers the form's question with the days for the plan asked about, whether the one visit's fit is paid for in the
 * app before it starts, asked of a hold, whether its link still waits, and the add-ons offered with a service of their
 * own patch; returns the questions asked. `daysFor` is given the add-ons asked with the days, by code.
 */
export async function answerOpen(
  page: Page,
  daysFor: (plan: string, addOns: readonly string[]) => ReturnType<typeof openDays>,
  paysInApp = false,
  linkWaits = false,
  addOns: readonly AddOnOffered[] = [],
): Promise<URL[]> {
  const asked: URL[] = [];
  await page.route(OPEN_WINDOWS, (route) => {
    const url = new URL(route.request().url());
    asked.push(url);
    const plan = url.searchParams.get("plan") ?? "";
    const link_waits = linkWaits && url.searchParams.has("hold");
    const days = daysFor(plan, url.searchParams.get("add_ons")?.split(",") ?? []);
    const offered = plan === "own_patch" ? addOns : [];
    return route.fulfill({ json: { plan, days, pays_in_app: paysInApp, link_waits, add_ons: offered } });
  });
  return asked;
}

/** An add-on as the days answer it with a service of their own patch: its code, name, minutes and price. */
export interface AddOnOffered {
  readonly code: string;
  readonly name: string;
  readonly minutes: number;
  readonly price: { readonly amount: number; readonly amount_ex_gst: number; readonly gst_percent: number };
}

/** Two made-up add-ons: dye, Rs. 800 and 30 minutes, and scalp care, Rs. 500 and 20, each with 5% GST in it. */
export const DYE: AddOnOffered = {
  code: "dye",
  name: "Dye",
  minutes: 30,
  price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 },
};
export const SCALP: AddOnOffered = {
  code: "scalp_care",
  name: "Scalp care",
  minutes: 20,
  price: { amount: 50_000, amount_ex_gst: 47_619, gst_percent: 5 },
};

/** Mocks the page's calls; returns the bookings and waitlist entries it sent. */
export async function mockApi(
  page: Page,
  answers: { consultation?: Answer; waitlist?: Answer } = {},
): Promise<Request[]> {
  const requests: Request[] = [];
  await fakeTurnstile(page);
  await mockNumberCode(page);
  // Unless a test gives the days, every start of every day is open.
  await answerOpen(page, () => openDays());
  await page.route("**/api/pincodes/*", (route) => {
    const pincode = route.request().url().split("/").pop();
    return route.fulfill({ json: pincode === SERVED.pincode ? SERVED : UNSERVED });
  });
  await page.route("**/api/lead", (route) => route.fulfill({ status: 201, json: {} }));
  await page.route(LEAD_PINCODE, (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/lead/served", (route) => route.fulfill({ status: 201, json: COUNTED.body }));
  await page.route("**/api/consultation", (route) => {
    requests.push(route.request());
    const answer = answers.consultation ?? { status: 201, body: BOOKED };
    return route.fulfill({ status: answer.status, json: answer.body });
  });
  await page.route("**/api/waitlist", (route) => {
    requests.push(route.request());
    const answer = answers.waitlist ?? {
      status: 201,
      body: { area: UNSERVED.area, credits: false, invite: "unknown" },
    };
    return route.fulfill({ status: answer.status, json: answer.body });
  });
  return requests;
}

/** Opens a friend's invite, which this browser then remembers, before the page books. */
export async function openInvite(page: Page): Promise<void> {
  await page.route(`**/api/r/${CODE}`, (route) => route.fulfill({ json: INVITE }));
  await visit(page, `/r/${CODE}`);
  await expect(page.getByText("Rohit sent you this")).toBeVisible();
}

export const remembered = (page: Page) => page.evaluate(() => localStorage.getItem("mm_invite"));

/** The box every form that books asks the visitor to tick, by its whole line. */
export const AGREE_TERMS = Object.values(referralCopy.referral.form.agree).join("");

/** Where the agreement on /book's first step, and on the consultation's, is ticked. */
export const CONSULTATION_CONSENT = referralCopy.referral.consultation.consent.says;

/**
 * Continue, which keeps the name and number, then the WhatsApp code it sends: the pincode opens (ADR 0363). A number
 * this tab proved already, at the try-on or an earlier booking, is not sent a code.
 */
export async function keepAndProve(page: Page): Promise<void> {
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  const code = page.getByLabel(siteCopy.numberCode.label);
  const pincode = page.getByLabel(referralCopy.referral.pincode.label);
  await expect(code.or(pincode)).toBeVisible();
  if (await code.isVisible()) await enterNumberCode(page, siteCopy.booking.confirmNumber);
  await expect(pincode).toBeFocused();
}

/** The Leads the page counted for the ads. */
export const leadsCounted = async (page: Page) =>
  (await analyticsEvents(page)).filter(([name]) => name === "generate_lead").map(([, parameters]) => parameters);

/** /book's first step filled in: the name, the number and the agreement. */
export async function fillFirstStep(page: Page, mobile = "9810000000"): Promise<void> {
  await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Visitor");
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill(mobile);
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
}

/** /book's first step: the name, the number and the agreement, kept before anything else (ADR 0116), then the code. */
export async function leaveDetails(page: Page, mobile = "9810000000"): Promise<void> {
  await page.getByLabel(siteCopy.tryOn.gate.name).fill("Test Visitor");
  await page.getByLabel(siteCopy.tryOn.gate.mobile).fill(mobile);
  await expect(page.getByRole("checkbox", { name: CONSULTATION_CONSENT })).toBeChecked();
  await page.getByRole("checkbox", { name: AGREE_TERMS }).check();
  await keepAndProve(page);
}

/** A pincode checked. */
export async function checkPincode(page: Page, pincode: string): Promise<void> {
  await page.getByLabel(referralCopy.referral.pincode.label).fill(pincode);
  await page.getByRole("button", { name: referralCopy.referral.pincode.check }).click();
}

/** Book, once the pincode is one we serve: on to the visit. */
export async function bookServed(page: Page): Promise<void> {
  await page.getByRole("button", { name: siteCopy.booking.start }).click();
  await expect(page.getByText("Step 2 · Your visit")).toBeVisible();
}

/** /book, at the pincode, the number proved. */
export async function openAtPincode(page: Page): Promise<void> {
  await visit(page, "/book");
  await leaveDetails(page);
}

/** /book, for the served pincode, at the visit. */
export async function openForm(page: Page): Promise<void> {
  await openAtPincode(page);
  await checkPincode(page, SERVED.pincode);
  await bookServed(page);
}

/** /book, for the pincode we do not serve, at the list. */
export async function openWaitlist(page: Page): Promise<void> {
  await openAtPincode(page);
  await checkPincode(page, UNSERVED.pincode);
}

/** The form's start times. */
export const startTimes = (page: Page) => page.getByRole("group", { name: referralCopy.referral.consultation.window });

/** The times are in, one of them chosen: the form's button goes on from here. */
export async function timesShown(page: Page): Promise<void> {
  await expect(startTimes(page).getByRole("radio", { checked: true })).toHaveCount(1);
}

/** On from the visit to the address. */
export async function toAddress(page: Page): Promise<void> {
  await timesShown(page);
  await page.getByRole("button", { name: siteCopy.booking.next }).click();
  await expect(page.getByText("Step 3 · Your address")).toBeFocused();
}

/** The address filled in and the booking sent: the first step proved the number, so no code is asked. */
export async function fillAndBook(page: Page): Promise<void> {
  await fillAddress(page);
  await page.getByRole("button", { name: referralCopy.referral.consultation.submit }).click();
}

/** From the visit: on to the address, and booked. */
export async function continueAndBook(page: Page): Promise<void> {
  await toAddress(page);
  await fillAndBook(page);
}

export async function bookHere(page: Page): Promise<void> {
  await openForm(page);
  await continueAndBook(page);
}

/** The lead calls /book's first step makes, answered as the API answers every number. */
export async function leadCalls(page: Page): Promise<Request[]> {
  const calls: Request[] = [];
  await page.route("**/api/lead", (route) => {
    calls.push(route.request());
    return route.fulfill({ status: 201, json: {} });
  });
  return calls;
}

/** Where each pincode given at the first step is kept with the lead (ADR 0391). */
export const LEAD_PINCODE = "**/api/lead/pincode";

/** The pincodes the page told us of, none of them ever answered: no step may wait on one. */
export async function pincodesTold(page: Page): Promise<unknown[]> {
  const told: unknown[] = [];
  await page.route(LEAD_PINCODE, (route) => {
    told.push(route.request().postDataJSON());
  });
  return told;
}

/** Book's answer for the press that counted the lead. */
export const COUNTED = { status: 201, body: { counted: true, person_key: PERSON_KEY } };

/** Book's calls for a served pincode, answered in turn by `answers`, the last for every call after it. */
export async function servedCalls(page: Page, answers: readonly Answer[] = [COUNTED]) {
  const calls: Request[] = [];
  await page.route("**/api/lead/served", (route) => {
    calls.push(route.request());
    const answer = answers[Math.min(calls.length, answers.length) - 1] ?? COUNTED;
    return route.fulfill({ status: answer.status, json: answer.body });
  });
  return calls;
}

/** What /book says beside the invite this browser remembers, before it sends it. */
export const TOLD =
  "You have an invite. Whoever invited you is told when you are fitted. That is when the 3 visits land.";
