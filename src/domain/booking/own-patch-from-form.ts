// A service of the client's own patch booked from a public form (docs/decisions/0406-service-your-own-patch.md). It is
// the one visit the forms book that is paid for: its slot is held while a Razorpay payment link is open, and the visit is
// booked once the link is paid, as one ops book is (./visit-booking.ts).

import type { BookingWindow } from "../../config/scheduling.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { linkOpenUntil } from "../../policy/pay-by-link.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import { indiaInstant } from "../../lib/india-time.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { termsInForce } from "../visits/visit-changes.ts";
import { heldOnLink } from "./hold-stages.ts";
import { offeredServices } from "./services.ts";
import type { Hold } from "./hold-slot.ts";
import { type FormRequest, LINK_NOT_MADE, type Refusal } from "./public-booking.ts";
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
  // Before the start chosen, as the form offers it (openDays), or the window's first with none.
  const closesAt =
    asked.startsAt === null
      ? await linkClosesAt(db, asked, now, inputs.paymentLinks)
      : linkOpenUntil(now, asked.startsAt, inputs.paymentLinks);
  if (closesAt === null) return null;
  const holdSeconds = Math.floor((closesAt.getTime() - now.getTime()) / 1000);
  return { closesAt, holdSeconds, graceSeconds: inputs.paymentHold.grace * 60 };
}

/** How long a press may take to make its link; a hold with none by then was left by one cut off before it did. */
const LINK_MADE_WITHIN_MS = 2 * MINUTE_MS;

/** A service the person booked and has not paid for, its slot still held. */
export interface WaitingOnLink {
  readonly id: string;
  /** Its link while it still takes payment; null once closed, for its few minutes' grace, or where none was made. */
  readonly url: string | null;
  readonly date: string;
  readonly window: BookingWindow;
  readonly startsAt: Date;
}

/**
 * The service held for them on its link, so one person is never sent two links: the form sends them back to it for the
 * same time, and lets it go for another. Null with none held, or while its link is being made.
 */
export async function ownPatchOnLink(db: D1Database, personId: string, now: Date): Promise<WaitingOnLink | null> {
  const held = await db
    .prepare(
      `SELECT id, CASE WHEN expires_at > ?3 THEN payment_link_url END AS url, date, window_label AS window, starts_at
       FROM slot_holds
       WHERE person_id = ?1 AND tier = ?2 AND confirmed_at IS NULL
         AND (payment_link_url IS NOT NULL OR created_at <= ?4) AND starts_at IS NOT NULL AND ${heldOnLink("slot_holds", "?3")}
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(personId, OWN_PATCH_TIER, now.toISOString(), new Date(now.getTime() - LINK_MADE_WITHIN_MS).toISOString())
    .first<Omit<WaitingOnLink, "startsAt"> & { readonly starts_at: string }>();
  if (held === null) return null;
  const { starts_at, ...rest } = held;
  return { ...rest, startsAt: new Date(starts_at) };
}

/** The service they asked for before, to pay for where it is, by its link still open: asked for at the same time. */
export function sameAgain(
  { date, window, startsAt }: WaitingOnLink,
  known: { readonly personId: string; readonly area: string; readonly payUrl: string },
): Booked {
  const nothingElse = { credits: false, invite: "unknown", discountCode: null } as const;
  return { ok: true, ...known, state: "to_pay", date, window, startsAt, plan: "own_patch", ...nothingElse };
}

/**
 * Lets the one they asked for before go, its link cancelled. Null once it is; refused where Razorpay cannot say the link
 * is shut, and as a time just taken where it was paid a moment ago.
 */
export async function letEarlierGo(form: FormRequest, holdId: string): Promise<Refusal | null> {
  const gone = (await form.links?.letGo(holdId, "asked_for_another_time")) ?? "unavailable";
  if (gone === "let_go" || gone === "not_found") return null;
  return { ok: false, code: gone === "closed" ? "taken" : "unavailable" };
}

/**
 * Whether another press of theirs, at the same moment, held one before this: neither saw the other's, so the one
 * written first stands. `earlier` is the one this is to take the place of.
 */
async function heldBefore(db: D1Database, holdId: string, earlier: string | null, now: Date): Promise<boolean> {
  const first = await db
    .prepare(
      `SELECT 1 FROM slot_holds h JOIN slot_holds mine ON mine.id = ?1
       WHERE h.person_id = mine.person_id AND h.tier = mine.tier AND h.rowid < mine.rowid AND h.id IS NOT ?2
         AND ${heldOnLink("h", "?3")} LIMIT 1`,
    )
    .bind(holdId, earlier, now.toISOString())
    .first();
  return first !== null;
}

/**
 * The link its hold waits on, once the lead is on record. The one they asked for before is let go only now that the new
 * time is theirs, and before the new link is made, so they never have two to pay. Refused, the new slot let go, where
 * the earlier one stands, and where Razorpay made no link.
 */
export async function payLinkFor(
  form: FormRequest,
  held: { readonly hold: Hold; readonly closesAt: Date; readonly earlier: string | null },
  booking: { readonly request: ConsultationRequest; readonly personId: string; readonly visit: SiteVisit },
): Promise<{ readonly ok: true; readonly state: "to_pay"; readonly payUrl: string } | Refusal> {
  const { hold, closesAt, earlier } = held;
  const { request, personId, visit } = booking;
  const givenUp = async (refusal: Refusal, why: string): Promise<Refusal> => {
    await form.links?.letGo(hold.id, why);
    return refusal;
  };
  if (await heldBefore(form.db, hold.id, earlier, form.now)) return givenUp({ ok: false, code: "taken" }, "held_twice");
  const stands = earlier === null ? null : await letEarlierGo(form, earlier);
  if (stands !== null) return givenUp(stands, "earlier_one_stands");
  const asked = { ...ownPatchAsked(personId, request), window: hold.window, startsAt: hold.startsAt };
  const sale = { service: { name: visit.name ?? "" }, price: visit.price };
  const payUrl = (await form.links?.make({ hold, asked, sale, closesAt })) ?? null;
  return payUrl === null
    ? givenUp({ ok: false, code: "unavailable" }, LINK_NOT_MADE)
    : { ok: true, state: "to_pay", payUrl };
}
