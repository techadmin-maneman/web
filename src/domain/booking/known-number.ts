// What a booking form answers a number we know that books nothing from it (./public-consultation.ts): the visit they
// have still to come, that they book in the app, or that we do not come to their address, on the page once the number's
// code proved it and on WhatsApp (src/policy/site-booking.ts); or the service they asked for before and have still to
// pay for.

import { HOUR_MS } from "../../lib/durations.ts";
import type { Plan } from "../../policy/one-visit.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { notBookedFromSite } from "../../policy/site-booking.ts";
import { isFitted } from "../visits/client-visits.ts";
import { bookableTypes, liveVisitOf } from "./availability.ts";
import { earlierBooking } from "./own-patch-from-form.ts";
import { type FormRequest, queueMessage, type Refusal } from "./public-booking.ts";
import type { Booked, ConsultationRequest, NotBooked } from "./public-consultation.ts";
import { siteNotice, type SiteNoticeKind } from "./site-notices.ts";

/** A client we know by the number proved. */
interface Known {
  readonly personId: string;
  /** Whether the address on their account is in a pincode we do not come to. */
  readonly addressOutsideArea: boolean;
  /** The place typed, as any booking is answered it. */
  readonly area: string;
}

/** The visit a plan books, of which a client has one at a time. */
const oneOf = (plan: Plan) =>
  plan === "own_patch"
    ? ({ type: "service", tier: OWN_PATCH_TIER } as const)
    : ({ type: "consultation", tier: null } as const);

/** Why they book nothing, with the visit they asked for where they have one still to come; null when they may book it. */
async function notBookedFor(
  { db, now }: FormRequest,
  plan: Plan,
  { personId, addressOutsideArea }: Known,
): Promise<Pick<NotBooked, "reason" | "consultation"> | null> {
  const asked = oneOf(plan);
  const [toCome, types, fitted] = await Promise.all([
    liveVisitOf(db, personId, { ...asked, now }),
    bookableTypes(db, personId, now),
    isFitted(db, personId),
  ]);
  // A client we fitted books a service too, but their package's, in the app.
  const mayBook = types.includes(asked.type) && !(plan === "own_patch" && fitted);
  const reason = notBookedFromSite({ addressOutsideArea, hasOneToCome: toCome !== null, mayBook });
  return reason === null ? null : { reason, consultation: toCome };
}

/**
 * A notice to a person we know, written and queued on its own. The form inside WhatsApp stays open on its button, so
 * pressing it again tells them once an hour.
 */
async function tellPrivately(form: FormRequest, personId: string, kind: SiteNoticeKind): Promise<void> {
  const since = form.via === "whatsapp" ? { since: new Date(form.now.getTime() - HOUR_MS) } : {};
  const notice = siteNotice(form.db, { personId, kind, now: form.now, ...since });
  const { meta } = await notice.statement.run();
  if (meta.changes > 0) await queueMessage(form, notice.id);
}

/** The answer in place of a booking, nothing written of the person; null for one who may book what they asked for. */
export async function answerKnownNumber(
  form: FormRequest,
  request: ConsultationRequest,
  known: Known,
): Promise<Booked | NotBooked | Refusal | null> {
  const { personId, area } = known;
  // Read first: while its link is open, a service of their own patch is none they may book (bookableTypes).
  const waiting = request.plan === "own_patch" ? await earlierBooking(form, request, personId) : null;
  if (waiting !== null) return waiting.ok ? { ...waiting, area } : waiting;
  const notBooked = await notBookedFor(form, request.plan, known);
  if (notBooked === null) return null;
  await tellPrivately(form, personId, notBooked.reason);
  form.log.info("consultation_not_booked", { reason: notBooked.reason, one_visit: request.plan === "one_visit" });
  return { ok: true, state: "not_booked", personId, ...notBooked };
}
