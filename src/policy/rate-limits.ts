// Every limit counted in D1 (src/domain/sign-in/rate-limit.ts), by its scope: the window it counts in, and how many uses that
// window allows. A scope is a key of this table, so a mistyped one is a type error rather than a new count with no
// limit. A limit that differs by environment, or that a local run may raise (src/config/limits.ts), is read from the
// settings.

import type { Settings } from "../config/settings.ts";
import { CEILINGS, type Ceiling } from "./daily-ceilings.ts";
import { CODE_CHECKS } from "./discount-codes.ts";
import { GRIEVANCES_PER_DAY } from "./grievances.ts";
import { INVITE_MISSES_PER_ADDRESS_HOURLY } from "./invites.ts";
import { PROBLEM_ADDS_PER_DAY, PROBLEMS_PER_DAY } from "./problems.ts";
import {
  CHAT_PHOTO_UPLOADS_DAILY,
  LIBRARY_UPLOADS_DAILY,
  PHOTO_UPLOADS_PER_TECHNICIAN_DAILY,
  STOCK_PHOTO_UPLOADS_DAILY,
} from "./storage-share.ts";

/** The window a count runs in: India's day, or India's hour. */
export type Period = "day" | "hour";

interface RateLimit {
  readonly per: Period;
  /** How many uses a window allows: a figure, or the setting that holds it. */
  readonly limit: number | ((settings: Settings) => number);
}

/** Address suggestions one asker may have in a day, so no one asker can spend the day's geocode ceiling. */
const SUGGESTIONS_PER_DAY = 120;

/** The times one proved number may press /book's Book in a day: Back and Book again, and another pincode, many times over. */
const BOOK_PRESSES_PER_DAY = 10;

/** The pincodes one proved number may give at a booking's first step in a day: a home, an office and more of each. */
const LEAD_PINCODES_PER_DAY = 30;

/** The photographs one number may send in the try-on form inside WhatsApp in a day, those we cannot use among them. */
const FORM_PHOTOS_PER_DAY = 10;

/** The times one client may hold in an hour. */
export const HOLDS_PER_HOUR = 30;

export const RATE_LIMITS = {
  // A page's report of its visitor's landing (docs/decisions/0288-attribution-and-conversions.md): a mobile network
  // puts many people behind one address, so the hour allows many; past it the page is answered with nothing kept.
  "visit:ip": { per: "hour", limit: 300 },

  // The site's booking and waitlist forms (docs/decisions/0011-lead-api.md).
  "booking:ip": { per: "day", limit: (settings) => settings.leadIpDailyLimit },
  "booking:mobile": { per: "day", limit: (settings) => settings.leadMobileDailyLimit },

  // Login codes, and the site's codes, each surface counted apart (docs/decisions/0030-one-time-codes.md).
  "login:code:ip": { per: "hour", limit: (settings) => settings.login.codeIpHourlyLimit },
  "login:code:mobile": { per: "day", limit: (settings) => settings.login.codeMobileDailyLimit },
  "tech:code:ip": { per: "hour", limit: (settings) => settings.login.codeIpHourlyLimit },
  "tech:code:mobile": { per: "day", limit: (settings) => settings.login.codeMobileDailyLimit },
  // Every booking from the site asks one, so an address counts them by the day, as it does bookings: a mobile network
  // puts many people behind one address (docs/decisions/0285-every-site-booking-is-a-sign-in.md).
  "form:code:ip": { per: "day", limit: (settings) => settings.leadIpDailyLimit },
  "form:code:mobile": { per: "day", limit: (settings) => settings.login.codeMobileDailyLimit },
  // /book's Book, by the proved number (docs/decisions/0363-the-number-proved-and-the-area-first.md).
  "lead_served:mobile": { per: "day", limit: BOOK_PRESSES_PER_DAY },
  // Each pincode given there before it (docs/decisions/0391-cohorts-before-a-booking.md).
  "lead_pincode:mobile": { per: "day", limit: LEAD_PINCODES_PER_DAY },

  // The try-on (docs/decisions/0014-try-on-api.md), and its result messages to one number (ADR 0104).
  "tryon:upload:ip": { per: "hour", limit: (settings) => settings.tryon.uploadIpHourlyLimit },
  "tryon:generate:ip": { per: "hour", limit: (settings) => settings.tryon.generateIpHourlyLimit },
  "tryon:claim:mobile": { per: "day", limit: (settings) => settings.tryon.claimMobileDailyLimit },
  "message:result:mobile": { per: "day", limit: (settings) => settings.tryon.resultMessageMobileDailyLimit },
  // A photograph sent inside WhatsApp comes from no visitor's address, so its number is counted
  // (docs/decisions/0379-the-try-on-inside-whatsapp.md).
  "tryon:form_photo:mobile": { per: "day", limit: FORM_PHOTOS_PER_DAY },

  // What one client may ask of us in a day.
  "grievance:person": { per: "day", limit: GRIEVANCES_PER_DAY },
  // The times a client holds in an hour, each one in place of the last: enough to change their mind many times over,
  // and no more, as a hold may move a technician's draft to make room (docs/decisions/0292-room-made-at-booking.md).
  "hold:person": { per: "hour", limit: HOLDS_PER_HOUR },
  // The times a client goes to pay for a fit, each perhaps a Razorpay order, and a technician asks whether it is paid,
  // each a Razorpay call (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): ample for a visit's minutes.
  "fit_pay:person": { per: "hour", limit: 20 },
  "fit_check:visit": { per: "hour", limit: 60 },
  "number_change:person": { per: "day", limit: 3 },
  // Something wrong with their hair system or a visit, told to Care from the app.
  "problem:person": { per: "day", limit: PROBLEMS_PER_DAY },
  // What they add to their reports: an update, a reopening, a photograph (docs/decisions/0259-the-issue-log.md).
  "problem_add:person": { per: "day", limit: PROBLEM_ADDS_PER_DAY },
  // Their own try-on's photograph and look, counted apart from the site's result links so the site's traffic never
  // turns them away (ADR 0014's R2 budget is held by the number of clients).
  "tryon_image:person": { per: "day", limit: 200 },
  // Photographs stored, at a rate no day's work makes past (src/policy/storage-share.ts): a technician's phone, ops'
  // stock photographs together, and those staff send in chats together.
  "photo_upload:technician": { per: "day", limit: PHOTO_UPLOADS_PER_TECHNICIAN_DAILY },
  "photo_upload:stock": { per: "day", limit: STOCK_PHOTO_UPLOADS_DAILY },
  "photo_upload:chat": { per: "day", limit: CHAT_PHOTO_UPLOADS_DAILY },
  library_upload: { per: "day", limit: LIBRARY_UPLOADS_DAILY },
  address_suggest: { per: "day", limit: SUGGESTIONS_PER_DAY },
  ops_address_suggest: { per: "day", limit: SUGGESTIONS_PER_DAY },
  // A visitor to the site's booking form, by their address's salted hash.
  site_address_suggest: { per: "day", limit: SUGGESTIONS_PER_DAY },
  // A client's presses of Continue on the WhatsApp booking form's address and building, by their number's salted hash:
  // each one a search, where the site's is a keystroke, so a few bookings' worth, and no number spends the day's ceiling.
  whatsapp_address_suggest: { per: "day", limit: 20 },
  // A one visit's payment link texted again from the technician's phone, so a tap cannot flood the client
  // (docs/decisions/0246-closed-and-sent-back.md).
  "payment_link_resend:visit": { per: "day", limit: 3 },
  // An advance's link texted again from a demo's close, the same (docs/decisions/0432-an-advance-on-the-fit.md).
  "advance_link_resend:visit": { per: "day", limit: 3 },
  // A discount code checked, right or wrong, so none can be found by guessing (docs/decisions/0108-discount-codes.md).
  "discount_code:ip": { per: "hour", limit: CODE_CHECKS.perAddressHourly },
  "discount_code:person": { per: "day", limit: CODE_CHECKS.perNumberDaily },

  // Invites (docs/decisions/0048-referrals.md): codes that are not there, and an open counted once a day per address.
  "invite_miss:ip": { per: "hour", limit: INVITE_MISSES_PER_ADDRESS_HOURLY },
  invite_open: { per: "day", limit: 1 },
  // Payment link tokens that are not there or have closed, so none is found by guessing
  // (docs/decisions/0300-payment-links-on-whatsapp.md).
  "pay_link_miss:ip": { per: "hour", limit: INVITE_MISSES_PER_ADDRESS_HOURLY },

  // The calling provider's question as a call to us comes in, from every call together
  // (docs/decisions/0472-the-main-line-answered.md): far more than the line takes in an hour.
  call_lookup: { per: "hour", limit: 300 },
  // What it asks for the person on a call, from every call together (docs/decisions/0473-free-times-on-a-call.md).
  call_booking: { per: "hour", limit: 300 },
  // The same from one call, so that none uses up what the others may ask.
  "call_booking:call": { per: "hour", limit: 20 },

  // The apps' error reports: per address, and from every address together.
  "client_error:ip": { per: "hour", limit: 20 },
  "client_error:all": { per: "hour", limit: 300 },
  // Checkout failing to load, counted once an hour for each signed-in client, so it takes three clients' failures to
  // raise the alert (docs/decisions/0277-alerts-that-come-sooner.md).
  "checkout_unavailable:person": { per: "hour", limit: 1 },
  // What the site's pages' policies refused, as their browsers report it.
  "csp_report:ip": { per: "hour", limit: 20 },
  "csp_report:all": { per: "hour", limit: 300 },

  // The global daily ceilings as each environment's config gives them, until ops set their own in Settings · Rules
  // (src/domain/platform/ceilings.ts), and their one alert a day each.
  "ceiling:upload": { per: "day", limit: (settings) => settings.tryon.uploadDailyCeiling },
  "ceiling:render": { per: "day", limit: (settings) => settings.tryon.renderDailyCeiling },
  "ceiling:result_read": { per: "day", limit: (settings) => settings.tryon.resultReadDailyCeiling },
  "ceiling:login_code": { per: "day", limit: (settings) => settings.login.codeDailyCeiling },
  "ceiling:tech_code": { per: "day", limit: (settings) => settings.login.techCodeDailyCeiling },
  "ceiling:form_code": { per: "day", limit: (settings) => settings.login.formCodeDailyCeiling },
  "ceiling:geocode": { per: "day", limit: (settings) => settings.geocode.dailyCeiling },
  // The dispatch board's Google calls: a month of either stays far inside the 70,000 Google gives free (ADR 0120).
  "ceiling:route": { per: "day", limit: 1000 },
  "ceiling:route_map": { per: "day", limit: 300 },
  "alert:ceiling": { per: "day", limit: 1 },
  // Each city's tomorrow, re-planned and checked on Google once in the half hour before its lock
  // (src/domain/booking/allotment-lock.ts).
  evening_check: { per: "day", limit: 1 },
} as const satisfies Readonly<Record<string, RateLimit>>;

export type RateLimitScope = keyof typeof RATE_LIMITS;

/** Counts with no limit of their own, read to raise an alert once they reach a figure. */
export const COUNTERS = {
  login_code_failed: { per: "hour" },
  turnstile_unavailable: { per: "hour" },
} as const satisfies Readonly<Record<string, { readonly per: Period }>>;

export type Counter = keyof typeof COUNTERS;

/** Each ceiling as an environment's config gives it, which stands until ops set their own (./ops-settings-ceilings.ts). */
export const ceilingsIn = (settings: Settings): Readonly<Record<Ceiling, number>> =>
  Object.fromEntries(CEILINGS.map((ceiling) => [ceiling, limitOf(`ceiling:${ceiling}`, settings)])) as Record<
    Ceiling,
    number
  >;

/** How many uses the scope's window allows under these settings. */
export function limitOf(scope: RateLimitScope, settings: Settings): number {
  const { limit } = RATE_LIMITS[scope] as RateLimit;
  return typeof limit === "number" ? limit : limit(settings);
}
