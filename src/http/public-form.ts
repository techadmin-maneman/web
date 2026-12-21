// What the site's booking and waitlist forms check of the person sending them: their number, their Turnstile
// token, and the day's limits per number and address (docs/decisions/0051-booking-from-the-site.md). The booking
// itself is src/domain/booking/public-booking.ts, handed this request as a FormRequest.

import type { Context } from "hono";
import { letHeldBookingGo, LINK_NOT_MADE } from "../domain/booking/held-bookings.ts";
import { sendHoldLink } from "../domain/booking/hold-link.ts";
import type { SiteBooking } from "../domain/booking/open-windows.ts";
import type { Checked, FormLinks, FormRequest } from "../domain/booking/public-booking.ts";
import { takeOne } from "../domain/sign-in/rate-limit.ts";
import { isTestNumber } from "../domain/platform/test-records.ts";
import { mobileHashOf } from "../domain/clients/number-codes.ts";
import { toE164 } from "../lib/mobile.ts";
import { skipsAddressLimits } from "../policy/staging-test-records.ts";
import { takesPaymentsOnline } from "../providers/payments/index.ts";
import { pinFor } from "./address-save.ts";
import { bookHold } from "./book-hold.ts";
import { queueContactSync } from "./contact-sync.ts";
import type { AppEnv } from "./context.ts";
import { provedNumber } from "./number-proof.ts";
import { tasksBefore } from "./task-board.ts";
import { checkTurnstile, visitorOf } from "./visitor.ts";
import { driveCheckOf } from "./drive-check.ts";
import { linkDepsOf } from "./queue-message.ts";
import { visitContextOf } from "./visit-context.ts";

/** The number, the Turnstile check and the daily limits, the same for both pages. */
async function checkPerson(c: Context<AppEnv>, mobile: string, token: string, name: string): Promise<Checked> {
  const mobileE164 = toE164(mobile);
  if (mobileE164 === null) return { ok: false, code: "invalid_request", fields: ["mobile"] };
  const visitor = await visitorOf(c);
  const turnstile = await checkTurnstile(c, token, visitor);
  if (turnstile === "rejected") return { ok: false, code: "turnstile_failed" };
  if (turnstile === "unavailable") return { ok: false, code: "unavailable" };
  const { settings, environment } = c.var.config;
  const at = { now: c.var.deps.now(), settings };
  const db = c.env.DB;
  // The address first: a refusal of the address costs the number nothing. Only staging lets a test record past it.
  const testRecord = environment === "staging" && (await isTestNumber(db, environment, mobileE164, name));
  const within =
    (skipsAddressLimits(environment, testRecord) || (await takeOne(db, "booking:ip", visitor.ipHash, at))) &&
    (await takeOne(db, "booking:mobile", await mobileHashOf(settings.ipHashSalt, mobileE164), at));
  if (!within) return { ok: false, code: "rate_limited" };
  return { ok: true, mobile: mobileE164, ipHash: visitor.ipHash };
}

/** How the site takes bookings now: whether clients book, and pay online, for themselves. */
export function siteBookingOf(c: Context<AppEnv>): SiteBooking {
  const { settings } = c.var.config;
  const paysOnline = settings.selfServeBooking && takesPaymentsOnline(c.var.deps.payments);
  return { selfServe: settings.selfServeConsultations, paysOnline };
}

/** The links a service of the client's own patch is paid for by, while clients book and pay online for themselves. */
function linksOf(c: Context<AppEnv>): FormLinks | null {
  const { now } = c.var.deps;
  if (!siteBookingOf(c).paysOnline) return null;
  const deps = linkDepsOf(c);
  return {
    make: async (held) => {
      const made = await sendHoldLink(c.env.DB, deps, { ...held, typedName: null }, now());
      return typeof made === "string" ? made : { url: made.shortUrl };
    },
    letGo: (holdId, reason) =>
      letHeldBookingGo(c.env.DB, deps, holdId, {
        now: now(),
        reason,
        alongside: [],
        linkAsked: reason === LINK_NOT_MADE,
      }),
  };
}

/** What src/domain/booking/public-booking.ts needs of this request. */
export function formRequest(c: Context<AppEnv>): FormRequest {
  let recordExits = () => Promise.resolve();
  return {
    db: c.env.DB,
    queues: { crm: c.env.CRM_QUEUE, messages: c.env.MESSAGE_QUEUE },
    log: c.var.log,
    requestId: c.var.requestId,
    now: c.var.deps.now(),
    environment: c.var.config.environment,
    // What nothing is paid for at booking: a consultation, or one visit, paid for at the visit.
    selfServeBooking: c.var.config.settings.selfServeConsultations,
    checkPerson: (mobile, token, name) => checkPerson(c, mobile, token, name),
    provedNumber: (codeId, mobileE164) => provedNumber(c, codeId, mobileE164),
    pinOf: (address, session) => pinFor(c, address, session),
    syncContact: (personId) => queueContactSync(c, personId),
    links: linksOf(c),
    bookHold: async (holdId) => {
      await bookHold(c, holdId);
      await recordExits();
    },
    tasksBefore: async (personId) => {
      recordExits = await tasksBefore(c, { person: personId, how: "visit_booked", by: "client" });
    },
    drives: driveCheckOf(c),
    visit: visitContextOf(c),
    via: "site",
  };
}
