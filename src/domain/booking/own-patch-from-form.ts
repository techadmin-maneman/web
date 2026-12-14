// A service of the client's own patch booked from a public form (docs/decisions/0406-service-your-own-patch.md). It is
// the one visit the forms book that is paid for: its slot is held while a Razorpay payment link is open, and the visit is
// booked once the link is paid, as one ops book is (./visit-booking.ts).

import type { BookingWindow } from "../../config/scheduling.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { linkOpenUntil } from "../../policy/pay-by-link.ts";
import { indiaInstant } from "../../lib/india-time.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { termsInForce } from "../visits/visit-changes.ts";
import { heldOnLink } from "./hold-stages.ts";
import { offeredServices } from "./services.ts";
import type { Hold } from "./hold-slot.ts";
import type { FormRequest, Refusal } from "./public-booking.ts";
import type { Booked, ConsultationRequest } from "./public-consultation.ts";
import type { SiteVisit } from "./site-visit.ts";
import { linkClosesAt, type VisitAsked } from "./visit-booking.ts";

/**
 * The service on a day in a city, at its price and under a service visit's terms. Null while ops offer none or charge
 * nothing for it. Whether the number's own client may book it is ./known-number.ts's.
 */
export async function ownPatchVisit(
  db: D1Database,
  on: { readonly date: string; readonly city: string | null },
): Promise<SiteVisit | null> {
  const offered = await offeredServices(db, on.date, ["service"], on.city);
  const service = offered.find(({ tier }) => tier === OWN_PATCH_TIER);
  if (service === undefined || service.price.amount === 0) return null;
  const inputs = await readOpsInputs(db, indiaInstant(on.date, "00:00"));
  return {
    service: { type: "service", tier: service.tier, minutes: service.minutes },
    name: service.name,
    price: service.price,
    terms: termsInForce(inputs, "service"),
  };
}

/** The visit as a payment link's booking reads it. */
export const ownPatchAsked = (
  personId: string,
  asked: Pick<VisitAsked, "date" | "window" | "startsAt">,
): VisitAsked => ({
  personId,
  kind: "service",
  tier: OWN_PATCH_TIER,
  technicianId: undefined,
  date: asked.date,
  window: asked.window,
  startsAt: asked.startsAt,
  oneVisit: false,
  code: undefined,
  covers: undefined,
});

/** How long its slot is held: until its link closes; null for a visit too close for one. */
export async function heldFor(
  db: D1Database,
  asked: VisitAsked,
  now: Date,
): Promise<{ readonly closesAt: Date; readonly holdSeconds: number; readonly graceSeconds: number } | null> {
  const inputs = await readOpsInputs(db, now);
  // Before the start chosen, as the form offers it (siteDays), or the window's first with none.
  const closesAt =
    asked.startsAt === null
      ? await linkClosesAt(db, asked, now, inputs.paymentLinks)
      : linkOpenUntil(now, asked.startsAt, inputs.paymentLinks);
  if (closesAt === null) return null;
  const holdSeconds = Math.floor((closesAt.getTime() - now.getTime()) / 1000);
  return { closesAt, holdSeconds, graceSeconds: inputs.paymentHold.grace * 60 };
}

/** A service the person booked and has not paid for, while its link is open. */
interface WaitingOnLink {
  readonly id: string;
  readonly url: string;
  readonly date: string;
  readonly window: BookingWindow;
  readonly startsAt: Date;
}

/**
 * The service held for them on its link, so one person is never sent two links: the form sends them back to it for the
 * same time, and lets it go for another. Null with none open.
 */
export async function ownPatchOnLink(db: D1Database, personId: string, now: Date): Promise<WaitingOnLink | null> {
  const held = await db
    .prepare(
      `SELECT id, payment_link_url AS url, date, window_label AS window, starts_at FROM slot_holds
       WHERE person_id = ?1 AND type = 'service' AND tier = ?2 AND confirmed_at IS NULL AND payment_link_url IS NOT NULL
         AND starts_at IS NOT NULL AND ${heldOnLink("slot_holds", "?3")}
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(personId, OWN_PATCH_TIER, now.toISOString())
    .first<Omit<WaitingOnLink, "startsAt"> & { readonly starts_at: string }>();
  if (held === null) return null;
  const { starts_at, ...rest } = held;
  return { ...rest, startsAt: new Date(starts_at) };
}

/**
 * A service of their own patch they asked for before and have not paid for: given back to pay where it is for the same
 * time, and let go, its link cancelled, for another. Null with none, or once let go; refused where Razorpay cannot say
 * the earlier link is shut, and as a time just taken where it was paid a moment ago.
 */
export async function earlierBooking(
  form: FormRequest,
  request: ConsultationRequest,
  personId: string,
): Promise<Omit<Booked, "area"> | Refusal | null> {
  const waiting = await ownPatchOnLink(form.db, personId, form.now);
  if (waiting === null || form.links === null) return null;
  const { id, url, date, window, startsAt } = waiting;
  if (request.startsAt?.getTime() === startsAt.getTime()) {
    const nothingElse = { credits: false, invite: "unknown", discountCode: null } as const;
    return {
      ok: true,
      personId,
      state: "to_pay",
      payUrl: url,
      date,
      window,
      startsAt,
      plan: "own_patch",
      ...nothingElse,
    };
  }
  const gone = await form.links.letGo(id, "asked_for_another_time");
  if (gone === "let_go" || gone === "not_found") return null;
  return { ok: false, code: gone === "closed" ? "taken" : "unavailable" };
}

/** The link its hold waits on, once the lead is on record; refused, its slot let go, where Razorpay made none. */
export async function payLinkFor(
  form: FormRequest,
  held: { readonly hold: Hold; readonly closesAt: Date },
  booking: { readonly request: ConsultationRequest; readonly personId: string; readonly visit: SiteVisit },
): Promise<{ readonly ok: true; readonly state: "to_pay"; readonly payUrl: string } | Refusal> {
  const { hold, closesAt } = held;
  const { request, personId, visit } = booking;
  const asked = { ...ownPatchAsked(personId, request), window: hold.window, startsAt: hold.startsAt };
  const sale = { service: { name: visit.name ?? "" }, price: visit.price };
  const payUrl = (await form.links?.make({ hold, asked, sale, closesAt })) ?? null;
  if (payUrl !== null) return { ok: true, state: "to_pay", payUrl };
  await form.links?.letGo(hold.id, "link_not_made");
  return { ok: false, code: "unavailable" };
}
