// What a booking form answers a number we know that books nothing from it (./public-consultation.ts): the visit they
// have still to come, that they book in the app, or that we do not come to their address, on the page once the number's
// code proved it and on WhatsApp (src/policy/site-booking.ts); or the service they asked for before and have still to
// pay for, at the same time.

import { HOUR_MS } from "../../lib/durations.ts";
import type { Address } from "../clients/profile.ts";
import type { Plan } from "../../policy/one-visit.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { notBookedFromSite } from "../../policy/site-booking.ts";
import { isFitted } from "../visits/client-visits.ts";
import { bookableTypes, liveVisitOf } from "./availability.ts";
import { letEarlierGo, ownPatchOnLink, sameAgain, type WaitingOnLink } from "./own-patch-from-form.ts";
import { type FormRequest, queueMessage, type Refusal } from "./public-booking.ts";
import type { Booked, ConsultationRequest, NotBooked } from "./public-consultation.ts";
import { siteNotice, type SiteNoticeKind } from "./site-notices.ts";

/** A client we know by the number proved. */
interface Known {
  readonly personId: string;
  /** The address on their account, where the visit goes; null for none. */
  readonly saved: Address | null;
  /** Whether it is in a pincode we do not come to. */
  readonly addressOutsideArea: boolean;
  /** The place typed, as any booking is answered it. */
  readonly area: string;
}

/** The visit a plan books, of which a client has one at a time. */
const oneOf = (plan: Plan) =>
  plan === "own_patch"
    ? ({ type: "service", tier: OWN_PATCH_TIER } as const)
    : ({ type: "consultation", tier: null } as const);

/**
 * Why they book nothing, with the visit they asked for where they have one still to come; null when they may book it.
 * `held`: a service of their own patch waits on its link, which this booking is to take the place of.
 */
async function notBookedFor(
  { db, now }: FormRequest,
  plan: Plan,
  { personId, addressOutsideArea }: Known,
  held: boolean,
): Promise<Pick<NotBooked, "reason" | "consultation"> | null> {
  const asked = oneOf(plan);
  const [toCome, types, fitted] = await Promise.all([
    liveVisitOf(db, personId, { ...asked, now }),
    bookableTypes(db, personId, now),
    isFitted(db, personId),
  ]);
  // A client we fitted books a service too, but their package's, in the app.
  const mayBook = (held || types.includes(asked.type)) && !(plan === "own_patch" && fitted);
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

/** What of an address is typed: its city is the pincode's, and its place on the map the building's. */
const TYPED = [
  "flat",
  "floor",
  "tower",
  "building",
  "line1",
  "line2",
  "landmark",
  "locality",
  "pincode",
  "accessNotes",
] as const satisfies readonly (keyof Address)[];

const isSaved = (saved: Address | null, typed: Address): boolean =>
  saved !== null && TYPED.every((part) => saved[part] === typed[part]);

/** The same service at the same time, still to pay for. Another address typed for it changes nothing, which they are told. */
async function askedAgain(
  form: FormRequest,
  request: ConsultationRequest,
  known: Known,
  waiting: WaitingOnLink & { readonly url: string },
) {
  const { personId, area } = known;
  if (!isSaved(known.saved, request.address)) await tellPrivately(form, personId, "address_on_account");
  return sameAgain(waiting, { personId, area, payUrl: waiting.url });
}

/** They may book: with the service held for them on its link, if any, which the new one takes the place of. */
interface MayBook {
  readonly ok: true;
  readonly state: "may_book";
  readonly earlier: string | null;
}

/** The answer in place of a booking, nothing written of the person; or that they may book what they asked for. */
export async function answerKnownNumber(
  form: FormRequest,
  request: ConsultationRequest,
  known: Known,
): Promise<Booked | NotBooked | Refusal | MayBook> {
  const { personId } = known;
  // Read first: while it is held, a service of their own patch is none they may book (bookableTypes).
  const waiting = request.plan === "own_patch" ? await ownPatchOnLink(form.db, personId, form.now) : null;
  const url = waiting?.url ?? null;
  if (waiting !== null && url !== null && request.startsAt?.getTime() === waiting.startsAt.getTime()) {
    return askedAgain(form, request, known, { ...waiting, url });
  }
  const notBooked = await notBookedFor(form, request.plan, known, waiting !== null);
  if (notBooked !== null) {
    await tellPrivately(form, personId, notBooked.reason);
    form.log.info("consultation_not_booked", { reason: notBooked.reason, one_visit: request.plan === "one_visit" });
    return { ok: true, state: "not_booked", personId, ...notBooked };
  }
  // With no link open there is nothing of it to keep while the new time is taken, which may be its own.
  const stands = waiting !== null && url === null ? await letEarlierGo(form, waiting.id) : null;
  return stands ?? { ok: true, state: "may_book", earlier: url === null ? null : (waiting?.id ?? null) };
}
