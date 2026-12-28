// What a booking form answers a number we know that books nothing from it (./public-consultation.ts): the visit they
// have still to come, that they book in the app, or that we do not come to their address, on the page once the number's
// code proved it and on WhatsApp (src/policy/site-booking.ts); or the service they asked for before and have still to
// pay for, at the same time.

import { HOUR_MS } from "../../lib/durations.ts";
import { type Address, currentAddress } from "../clients/profile.ts";
import { type Pincode, pincodeOf } from "../clients/service-area.ts";
import type { Plan } from "../../policy/one-visit.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { notBookedFromSite } from "../../policy/site-booking.ts";
import { isFitted } from "../visits/client-visits.ts";
import { bookableTypes, liveVisitOf } from "./availability.ts";
import { letEarlierGo, ownPatchOnLink, sameAgain, type WaitingOnLink } from "./own-patch-from-form.ts";
import { type FormRequest, queueMessage, type Refusal } from "./public-booking.ts";
import type { Booked, ConsultationRequest, NotBooked } from "./public-consultation.ts";
import { siteNotice, type SiteNoticeKind } from "./site-notices.ts";
import { addOnsKey } from "./add-ons.ts";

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

/**
 * The address on the account of a number we know and its pincode, none for a new number, and what is known of them; `area`
 * is the place typed.
 */
export async function whoIsKnown(
  db: D1Database,
  knownId: string | null,
  area: string,
): Promise<{ readonly saved: Address | null; readonly savedPincode: Pincode | null; readonly known: Known | null }> {
  const saved = knownId === null ? null : await currentAddress(db, knownId);
  const savedPincode = saved === null ? null : await pincodeOf(db, saved.pincode);
  const addressOutsideArea = saved !== null && savedPincode?.served !== 1;
  return {
    saved,
    savedPincode,
    known: knownId === null ? null : { personId: knownId, saved, addressOutsideArea, area },
  };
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

/** A service of their own patch held for them, its link open. */
type Held = WaitingOnLink & { readonly url: string };

/**
 * The one held for them whose link is open; null with none. One with no link open, closed or never made, has nothing to
 * keep, and is let go on the way to it: the time asked for may be its own, and an older one may stand behind it. While
 * another press may still be making one, they are asked to try again.
 */
async function openHoldOf(
  form: FormRequest,
  personId: string,
): Promise<{ readonly ok: true; readonly held: Held | null } | Refusal> {
  const waiting = await ownPatchOnLink(form.db, personId, form.now);
  if (waiting === null) return { ok: true, held: null };
  const { url, beingMade } = waiting;
  if (beingMade) return { ok: false, code: "unavailable" };
  if (url !== null) return { ok: true, held: { ...waiting, url } };
  return (await letEarlierGo(form, waiting.id)) ?? openHoldOf(form, personId);
}

/** The same service at the same time, still to pay for. Another address typed for it changes nothing, which they are told. */
async function askedAgain(form: FormRequest, request: ConsultationRequest, known: Known, held: Held) {
  const { personId, area } = known;
  if (!isSaved(known.saved, request.address)) await tellPrivately(form, personId, "address_on_account");
  return sameAgain(held, { personId, area });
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
  const standing =
    request.plan === "own_patch" ? await openHoldOf(form, personId) : ({ ok: true, held: null } as const);
  if (!standing.ok) return standing;
  let { held } = standing;
  if (held !== null && request.startsAt?.getTime() === held.startsAt.getTime()) {
    if (held.addOns === addOnsKey(request.addOns ?? [])) return askedAgain(form, request, known, held);
    // An add-on added or taken off at the same time: its link is for another price, and the time it holds is the one
    // asked for, so it is let go first (docs/decisions/0431-add-ons.md).
    const stands = await letEarlierGo(form, held.id);
    if (stands !== null) return stands;
    held = null;
  }
  const notBooked = await notBookedFor(form, request.plan, known, held !== null);
  if (notBooked === null) return { ok: true, state: "may_book", earlier: held?.id ?? null };
  await tellPrivately(form, personId, notBooked.reason);
  form.log.info("consultation_not_booked", { reason: notBooked.reason, one_visit: request.plan === "one_visit" });
  return { ok: true, state: "not_booked", personId, ...notBooked };
}

/**
 * What a known number whose time was refused is answered: that it was taken, or, of a demo, the one they have by now, which
 * is refused as taken is where another of theirs was booked since they were looked up (secondDemoSql).
 */
export async function takenOrTheirSecond(
  form: FormRequest,
  request: ConsultationRequest,
  known: Known,
  refused: Refusal,
): Promise<Booked | NotBooked | Refusal> {
  if (refused.code !== "taken" || request.plan === "own_patch") return refused;
  const answered = await answerKnownNumber(form, request, known);
  return answered.ok && answered.state === "may_book" ? refused : answered;
}
