// Booking a free consultation, or a consultation and fit in one visit, from the site's form or an invite (./public-booking.ts).

import { CONSULTATION_NOTICES, type LANDING_LINE, type ToldNotice } from "../../config/notices.ts";
import type { WHATSAPP_FORM_NOTICES } from "../../config/notices-in-whatsapp.ts";
import { oneVisitCode } from "./public-booking-code.ts";
import type { LossExtent } from "../../config/booking.ts";
import { HOLD_SECONDS, type BookingWindow } from "../../config/scheduling.ts";
import { HOUR_MS } from "../../lib/durations.ts";
import { type Plan, planStartsIn } from "../../policy/one-visit.ts";
import type { ConsentSource } from "../../policy/consents.ts";
import { addDays, indiaDate, indiaTime } from "../../lib/india-time.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { siteDays } from "./open-windows.ts";
import { bookedByRequest, tooSoon } from "./site-today.ts";
import { loadSlotSchedule } from "./slot-times.ts";
import { windowTimesOf } from "../../policy/slot-times.ts";
import { type NotBookedFromSite, notBookedFromSite, typedAddress } from "../../policy/site-booking.ts";
import { type Address, currentAddress, firstAddressStatement } from "../clients/profile.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";
import { pincodeOf, takesNewClientsOn, type Pincode } from "../clients/service-area.ts";
import { siteNotice, type SiteNoticeKind } from "./site-notices.ts";
import { type OneVisitCode, useOnNewHold, codeOnHold } from "../money/discount-code-holds.ts";
import type { LeadAttribution } from "../leads/leads.ts";
import type { InviteState } from "../referrals/referrals.ts";
import { clientCodeOf, type AnyInvite } from "../referrals/channels.ts";
import { liveVisitOf, bookableTypes, type LiveVisit } from "./availability.ts";
import { siteVisit, type SiteVisit } from "./site-visit.ts";
import { offeredProducts } from "./services.ts";
import { type FormRequest, type Refusal, queueMessage, applyInvite, recordLead } from "./public-booking.ts";
import { holdSlot } from "./hold-slot.ts";
import { personWithMobile, formPerson } from "./form-person.ts";

/** Where a booking is, as the client reads it: the area once ops have named it, its city until then. */
const placeOf = (pincode: Pincode): string => pincode.area ?? pincode.city;

/**
 * Why a person we know books nothing from a form, with their consultation still to come where they have one; null
 * when they may book a consultation there. `addressOutsideArea`: the address on their account is in a pincode we do
 * not come to.
 */
async function notBookedFor(
  db: D1Database,
  personId: string,
  { addressOutsideArea, now }: { readonly addressOutsideArea: boolean; readonly now: Date },
): Promise<Pick<NotBooked, "reason" | "consultation"> | null> {
  const [consultationToCome, types] = await Promise.all([
    liveVisitOf(db, personId, { type: "consultation", now }),
    bookableTypes(db, personId, now),
  ]);
  const reason = notBookedFromSite({
    addressOutsideArea,
    hasConsultationToCome: consultationToCome !== null,
    mayBookConsultation: types.includes("consultation"),
  });
  return reason === null ? null : { reason, consultation: consultationToCome };
}

/**
 * What ops have to act on while self-serve booking is off: the day and window the
 * person asked for, which no slot is held for, and whether it is the consultation
 * and fit in one visit. It leaves the console's task queue when their visit is
 * booked (src/domain/ops/tasks.ts). Asked again for the same day and window, the plan
 * asked last stands.
 */
function requestStatement(
  db: D1Database,
  input: {
    personId: string;
    pincode: string;
    date: string;
    window: BookingWindow;
    oneVisit: boolean;
    invite: AnyInvite | null;
    /** The discount code given for the one visit, which ops enter on the visit they book (ADR 0108). */
    discountCode: string | null;
    now: Date;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO consultation_requests (id, person_id, pincode, requested_date, requested_window, referral_code,
         created_at, one_visit, discount_code)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
       ON CONFLICT (person_id, requested_date, requested_window) DO UPDATE SET
         one_visit = excluded.one_visit, discount_code = excluded.discount_code`,
    )
    .bind(
      crypto.randomUUID(),
      input.personId,
      input.pincode,
      input.date,
      input.window,
      clientCodeOf(input.invite),
      input.now.toISOString(),
      input.oneVisit ? 1 : 0,
      input.discountCode,
    );
}

export interface ConsultationRequest {
  readonly name: string;
  readonly mobile: string;
  readonly pincode: string;
  /** Where the consultation is, typed in full; it must be in the pincode, and is written only if the person has none. */
  readonly address: Address;
  /** The building search's session, which the building's Place Details call closes; null where none ran. */
  readonly addressSession: string | null;
  readonly date: string;
  readonly window: BookingWindow;
  /** The start the form chose, in the window (docs/decisions/0210-booking-by-start-time.md); null for any start in it. */
  readonly startsAt: Date | null;
  readonly lossExtent: LossExtent | null;
  readonly turnstileToken: string;
  readonly attribution: LeadAttribution;
  /** The invite the friend arrived with, where there is one. */
  readonly invite: AnyInvite | null;
  /** The line beside the invite that told the friend their referrer hears of the fit; null where the page showed none. */
  readonly toldNotice: ToldNotice | null;
  /**
   * Where the consent on the form is given: the site's /book, an invite's page, or the form inside WhatsApp
   * (docs/decisions/0094-where-a-consent-was-given.md).
   */
  readonly source: Extract<ConsentSource, "site_booking" | "referral_landing" | "whatsapp_booking">;
  /** The line the agreement was given under where it was not the form's own: a city page's hero form's, or Hindi's. */
  readonly notice: typeof LANDING_LINE.version | (typeof WHATSAPP_FORM_NOTICES)["hi"]["booking"] | null;
  /** The consultation alone, or the consultation and the first fit in one visit, paid for at the visit. */
  readonly plan: Plan;
  /**
   * A discount code for the one visit, as typed on /book; null for none. It comes off the product's price at the
   * payment link.
   */
  readonly discountCode: string | null;
  /** The WhatsApp code that proved the number, which every booking needs; null for none. */
  readonly numberCodeId: string | null;
}

export interface Booked {
  readonly ok: true;
  /** Whom the visit is booked for. */
  readonly personId: string;
  /**
   * "booked" holds the slot and books it. "requested" is the day and window the
   * person asked for while self-serve booking is off, which ops confirm on
   * WhatsApp (docs/decisions/0060-an-invited-friend-reaches-ops-and-the-crm.md).
   */
  readonly state: "booked" | "requested";
  readonly date: string;
  readonly window: BookingWindow;
  /** When a booked visit starts; null for a request ops fix the hour of. */
  readonly startsAt: Date | null;
  /** The area once ops have named it, its city until then. */
  readonly area: string;
  /** Whether the invite's service visits apply. */
  readonly credits: boolean;
  /** The invite as it stands for this person: expired when theirs lapsed while they waited (src/policy/invites.ts). */
  readonly invite: InviteState;
  /** Whether it is the consultation and the first fit in one visit. */
  readonly oneVisit: boolean;
  /**
   * The discount code given, with what it takes off, while it stands on the booking or on the request ops book it
   * from; null when none was given, or another booking took its last use a moment before.
   */
  readonly discountCode: StandingCode | null;
}

/**
 * A number we know that the form books nothing for, and why. Its WhatsApp code proved the number, so the page says
 * it: a consultation still to come, a client who books in the app, or an address on the account where we do not come.
 */
export interface NotBooked {
  readonly ok: true;
  readonly state: "not_booked";
  /** Whose number it is. */
  readonly personId: string;
  readonly reason: NotBookedFromSite;
  /** Their consultation still to come, for "consultation_exists"; null otherwise. */
  readonly consultation: LiveVisit | null;
}

/** A code that stands on a site booking: the code, and what it takes off the hair system's price when they pay. */
export type StandingCode = Pick<OneVisitCode, "code" | "terms">;

/**
 * The request's own checks, before its number's: the pincode served and the day open for booking, a window the plan
 * starts in, a product for a one visit, and the address in the pincode booked at.
 */
async function checkRequest(
  db: D1Database,
  request: ConsultationRequest,
  context: { readonly now: Date; readonly selfServeBooking: boolean },
): Promise<{ ok: true; pincode: Pincode } | Refusal> {
  const { now } = context;
  const oneVisit = request.plan === "one_visit";
  const [pincode, products, inputs, schedule] = await Promise.all([
    pincodeOf(db, request.pincode),
    oneVisit ? offeredProducts(db, request.date) : [],
    readOpsInputs(db, now),
    loadSlotSchedule(db),
  ]);
  const hours = windowTimesOf(schedule.on(request.date));
  // A start is in the window asked for, on any day, whoever's the number, so a booking names the window booked.
  if (request.startsAt !== null) {
    const time = indiaTime(request.startsAt);
    if (time < hours[request.window].start || time >= hours[request.window].end) {
      return { ok: false, code: "invalid_request", fields: ["starts_at"] };
    }
  }
  const today = indiaDate(now);
  // The days the form offers: today too where ops let the visit be booked for today, from the lead time on.
  const { first, days, earliestToday } = siteDays(request.plan, inputs, now);
  const outside =
    request.date < first ||
    request.date > addDays(first, days - 1) ||
    (request.date === today &&
      tooSoon({
        request,
        hours,
        inputs,
        earliest: earliestToday,
        byRequest: await bookedByRequest(db, request, context.selfServeBooking),
      }));
  if (pincode === null || !takesNewClientsOn(pincode, today) || outside) {
    return { ok: false, code: "not_bookable" };
  }
  // The first fit's three hours do not fit in the evening (src/policy/one-visit.ts), which the form does not offer.
  if (!planStartsIn(request.plan, request.window)) {
    return { ok: false, code: "invalid_request", fields: ["window"] };
  }
  if (oneVisit && products.length === 0) return { ok: false, code: "no_product" };
  // The technician goes to the address, so it must be where the pincode said we come.
  if (request.address.pincode !== request.pincode) {
    return { ok: false, code: "invalid_request", fields: ["address.pincode"] };
  }
  return { ok: true, pincode };
}

/**
 * The person a booking is for, and what stands or falls with it: their consent, and the address where it is theirs
 * now, or the WhatsApp that tells its owner one is on the account already.
 */
async function bookingPerson(
  form: FormRequest,
  {
    request,
    knownId,
    checked,
    hasSavedAddress,
  }: {
    request: ConsultationRequest;
    knownId: string | null;
    checked: { mobile: string; ipHash: string | null };
    hasSavedAddress: boolean;
  },
) {
  const { db, now } = form;
  const person = formPerson(db, {
    knownId,
    mobile: checked.mobile,
    name: request.name,
    proved: true,
    testRecord: testRecordAtCreation(form.environment, request.name),
    purpose: "whatsapp_visits",
    notice: request.notice ?? CONSULTATION_NOTICES[request.source],
    source: request.source,
    ipHash: checked.ipHash,
    now,
  });
  const address = typedAddress({ hasSavedAddress });
  // The building chosen is pinned only where the typed address is the one written, once the checks have passed.
  const pin = address === "saved" ? await form.pinOf(request.address, request.addressSession) : null;
  // The page says nothing of an address already on the account; its owner is told on WhatsApp.
  const addressNotice =
    address === "on_account" ? siteNotice(db, { personId: person.id, kind: "address_on_account", now }) : null;
  const alongside = [
    ...person.statements,
    ...(address === "saved" ? [firstAddressStatement(db, person.id, request.address, { now, pin })] : []),
    ...(addressNotice === null ? [] : [addressNotice.statement]),
  ];
  return { person, address, addressNotice, alongside };
}

/**
 * A slot held for the visit while the day offers it, with the code's use on it; else the request, which waits for
 * ops. Refused when another booking took the slot first.
 */
async function holdOrRequest(
  form: FormRequest,
  {
    request,
    personId,
    visit,
    pincode,
    alongside,
    code,
  }: {
    request: ConsultationRequest;
    personId: string;
    visit: SiteVisit | null;
    pincode: Pincode;
    alongside: readonly D1PreparedStatement[];
    code: OneVisitCode | null;
  },
): Promise<{ ok: true; holdId: string | null; startsAt: Date | null; window: BookingWindow } | Refusal> {
  const { db, now } = form;
  const oneVisit = request.plan === "one_visit";
  if (visit === null) {
    const asked = { personId, pincode: pincode.pincode, date: request.date, window: request.window };
    const kept = { oneVisit, invite: request.invite, discountCode: code?.code ?? null, now };
    await db.batch([...alongside, requestStatement(db, { ...asked, ...kept })]);
    return { ok: true, holdId: null, startsAt: null, window: request.window };
  }
  const hold = await holdSlot({
    db,
    input: {
      personId,
      service: visit.service,
      date: request.date,
      window: request.window,
      ...(request.startsAt === null ? {} : { startsAt: request.startsAt }),
      price: visit.price,
      terms: visit.terms,
      oneVisit,
      pincode: pincode.pincode,
      from: form.via,
      alongside,
      afterHold: (newHold) =>
        code === null ? [] : [useOnNewHold(db, { codeId: code.codeId, personId, holdId: newHold }, now)],
    },
    now,
    holdSeconds: HOLD_SECONDS,
    drives: form.drives,
  });
  return hold === null
    ? { ok: false, code: "taken" }
    : { ok: true, holdId: hold.id, startsAt: hold.startsAt, window: hold.window };
}

/** The invite the booking came with, on record against the consultation it produced. */
function consultationInvite(
  form: FormRequest,
  request: ConsultationRequest,
  booked: { personId: string; pincode: Pincode },
) {
  return applyInvite(form.db, {
    invite: request.invite,
    personId: booked.personId,
    via: "consultation",
    pincode: booked.pincode.pincode,
    toldNotice: request.toldNotice,
    now: form.now,
  });
}

/** The booking's lead, for the CRM: who asked, for which day, at which pincode, and how they came. */
function consultationLead(
  form: FormRequest,
  {
    request,
    personId,
    mobile,
    pincode,
  }: { request: ConsultationRequest; personId: string; mobile: string; pincode: Pincode },
): Promise<string> {
  return recordLead(form, {
    personId,
    name: request.name,
    mobile,
    pincode,
    lossExtent: request.lossExtent,
    date: request.date,
    attribution: request.attribution,
    served: true,
    now: form.now,
  });
}

/**
 * Books the free consultation, or the consultation and fit in one visit: the slot, the lead, and the invite's credits
 * where they apply.
 */
export async function bookConsultation(
  form: FormRequest,
  request: ConsultationRequest,
): Promise<Booked | NotBooked | Refusal> {
  const { db, log, now } = form;
  const oneVisit = request.plan === "one_visit";
  const asked = await checkRequest(db, request, { now, selfServeBooking: form.selfServeBooking });
  if (!asked.ok) return asked;
  const { pincode } = asked;
  const checked = await form.checkPerson(request.mobile, request.turnstileToken, request.name);
  if (!checked.ok) return checked;
  // Nothing is looked up or written for a number until its WhatsApp code was entered, whatever the plan: the code then
  // signs the client into the app (docs/decisions/0285-every-site-booking-is-a-sign-in.md).
  if (!(await form.provedNumber(request.numberCodeId, checked.mobile))) {
    return { ok: false, code: "number_not_proved" };
  }

  // A slot is held and booked only while self-serve booking is on and the day offers what was asked for;
  // otherwise booking goes through WhatsApp, and what the person asked for waits for ops.
  const [knownId, visit] = await Promise.all([
    personWithMobile(db, checked.mobile),
    form.selfServeBooking ? siteVisit(db, request.plan, request.date, request.pincode) : null,
  ]);
  const saved = knownId === null ? null : await currentAddress(db, knownId);
  const savedPincode = saved === null ? null : await pincodeOf(db, saved.pincode);
  if (knownId !== null) {
    const addressOutsideArea = saved !== null && savedPincode?.served !== 1;
    const notBooked = await notBookedFor(db, knownId, { addressOutsideArea, now });
    if (notBooked !== null) return answerKnownNumber(form, { personId: knownId, oneVisit, ...notBooked });
  }
  // The visit goes to the address on the account where there is one, which is served, or the person would have been
  // answered above; else to the address typed, in the pincode checked.
  const visitPincode = savedPincode ?? pincode;
  const code = await oneVisitCode(form, request, knownId, { oneVisit, pincode: visitPincode.pincode });
  if (code?.ok === false) return code;
  const { person, address, addressNotice, alongside } = await bookingPerson(form, {
    request,
    knownId,
    checked,
    hasSavedAddress: saved !== null,
  });
  const placed = await holdOrRequest(form, {
    request,
    personId: person.id,
    visit,
    pincode: visitPincode,
    alongside,
    code,
  });
  if (!placed.ok) return placed;
  const { holdId, startsAt } = placed;
  // The code's use is written with the hold only while the code still has a use left for it, which another booking
  // may have taken a moment before.
  const codeStands = code !== null && (holdId === null || (await codeOnHold(db, holdId)) !== null);
  const standingCode = codeStands ? { code: code.code, terms: code.terms } : null;
  // Someone we knew may be in Books and the CRM already, with no address. Someone new is added to both with this
  // one, by the booking and its lead.
  if (knownId !== null && address === "saved") await form.syncContact(person.id);
  if (addressNotice !== null) await queueMessage(form, addressNotice.id);
  const invited = await consultationInvite(form, request, { personId: person.id, pincode: visitPincode });
  // The lead, with its touch, before the booking: the booking records its conversion under the channel the client has
  // by then, an invite's included (docs/decisions/0288-attribution-and-conversions.md).
  const leadId = await consultationLead(form, {
    request,
    personId: person.id,
    mobile: checked.mobile,
    pincode: visitPincode,
  });
  // Booked once the invite is on record, so the invite names the consultation it produced.
  if (holdId !== null) await form.bookHold(holdId);
  const state = holdId === null ? ("requested" as const) : ("booked" as const);
  log.info("consultation_booked", {
    state,
    hold_id: holdId,
    lead_id: leadId,
    invited: request.invite !== null,
    credits: invited.credits,
    one_visit: oneVisit,
    discount_code: codeStands,
  });
  return {
    ok: true,
    personId: person.id,
    state,
    date: request.date,
    window: placed.window,
    startsAt,
    // The place typed, as a new number is told, wherever the visit goes.
    area: placeOf(pincode),
    credits: invited.credits,
    invite: invited.invite,
    oneVisit,
    discountCode: standingCode,
  };
}

/** A number we know that books nothing: nothing is written of the person, and the page and WhatsApp say why. */
async function answerKnownNumber(
  form: FormRequest,
  known: Pick<NotBooked, "reason" | "consultation"> & { readonly personId: string; readonly oneVisit: boolean },
): Promise<NotBooked> {
  await tellPrivately(form, known.personId, known.reason);
  form.log.info("consultation_not_booked", { reason: known.reason, one_visit: known.oneVisit });
  return {
    ok: true,
    state: "not_booked",
    personId: known.personId,
    reason: known.reason,
    consultation: known.consultation,
  };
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
