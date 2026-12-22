// Booking a free consultation, and joining the waitlist where we do not come yet
// (docs/decisions/0051-booking-from-the-site.md). Three forms do this, and they do
// it the same way: the public site's /book, a friend's invite at /r/:code, and the
// one inside WhatsApp (docs/decisions/0376-booking-inside-whatsapp.md), which needs
// no code or Turnstile, since WhatsApp has proved the number. The pages differ only
// in the invite, which the landing passes always and the site only when the
// visitor's browser remembers one they opened, and the form said who is told of the
// fit beside it (docs/decisions/0089-an-invite-is-not-lost.md).
// A waitlist entry carries no invite for someone who has had, booked or asked for
// a visit: a form anyone can fill in with a number never attributes a client.
//
// Each booking leaves three records:
//
//   the slot,  held for the person and booked as their visit;
//   the lead,  so the CRM funnel sees every booking;
//   the person, the consent they gave, under the notice they were shown, and
//              the address the visit is at, which is theirs from then on,
//              unless they already had one, which is kept
//              (docs/decisions/0081-the-site-takes-the-address.md).
//
// The slot is what the client sees; the lead is what ops sees. A waitlist entry
// leaves the lead and the entry, and no slot or address.
//
// While self-serve booking is off, booking goes through WhatsApp. The slot is
// then a request instead: the day and window the person asked for, waiting for
// ops in the console's task queue
// (docs/decisions/0060-an-invited-friend-reaches-ops-and-the-crm.md). So it is
// too on a day the price book charges for a consultation, which a form with no
// payment cannot book.
//
// These forms need no login, a booking only a number its code proved, so they
// never rename the person the number belongs to, never replace the address they
// have, and never let go of a hold made in the app. A number with a consultation
// still to happen, or past consultations, books nothing, and is told why on the
// page and on WhatsApp (src/policy/site-booking.ts,
// src/domain/booking/site-notices.ts). A visit goes to the address already on the
// account, so that address's pincode is the one checked and booked; where we do
// not come to it, nothing is booked, and its owner is told so the same way. A
// number joining a waitlist is told of its invite as a new number would be. The
// person, their consent, their address and the slot are written in one batch: a
// slot that has gone leaves nothing behind (docs/decisions/0068-a-paid-hold-is-kept.md).
//
// The form may book the consultation and the fit in one visit instead, its
// number proved as every booking's is (src/policy/number-proof.ts): a first
// fit marked as one, three hours, with nothing paid. The client chooses the
// product with the technician and pays by a link once fitted, so the site still
// takes no money (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).
// The site's own form may carry a discount code for it, which stands on the
// booking and comes off the product's price at the link; while booking is off,
// it is kept on the request, for ops to enter on the visit they book, as it
// stood when typed (src/domain/money/requested-codes.ts).
//
// It may book a service of the client's own patch, the one visit it takes payment for: the slot is held while a
// Razorpay payment link is open, which the form then opens, and the visit is booked once it is paid
// (docs/decisions/0406-service-your-own-patch.md).
//
// The number, the Turnstile token and the day's limits are checked by the
// route's side (src/http/public-form.ts), which this is handed as checkPerson:
// after the pincode and the day, so a form refused for those costs neither.
//
// What both forms share is here: the request, the invite, the lead and the message. Booking is
// ./public-consultation.ts, joining the waitlist ./public-waitlist.ts, and the visit a day offers ./site-visit.ts.

import type { LossExtent } from "../../config/booking.ts";
import type { ToldNotice } from "../../config/notices.ts";
import type { Logger } from "../../log.ts";
import { enqueue, notifyMessage } from "../platform/enqueue.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";
import type { EnvironmentName } from "../../config/environments.ts";
import { attribute, type InviteState, type Via } from "../referrals/referrals.ts";
import { attributeToPartner, isPartnerInvite, type AnyInvite } from "../referrals/channels.ts";
import { PUBLIC_ORIGIN } from "../../config/environments.ts";
import { recordLeadConversionStatement } from "../attribution/conversions.ts";
import { touchForLead, type VisitContext } from "../attribution/lead-touch.ts";
import { saveBookingLead, type LeadAttribution } from "../leads/leads.ts";
import { type Pincode } from "../clients/service-area.ts";
import { inviteLapsed } from "../../policy/invites.ts";
import type { Address, AddressPin } from "../clients/profile.ts";
import type { Refusal as DomainRefusal } from "../../lib/refusal.ts";
import type { DriveCheck } from "./drive-check.ts";
import type { LetGo } from "./held-bookings.ts";
import type { LinkAsked, NoLink } from "./hold-link.ts";

/** The codes a submission is refused with; each carries its own status (src/http/errors.ts, ERROR_STATUS). */
type RefusalCode =
  | "invalid_request"
  | "turnstile_failed"
  | "rate_limited"
  | "unavailable"
  | "taken"
  | "not_bookable"
  | "code_not_applicable"
  | "no_product"
  | "number_not_proved";

/** What any form can be refused for before it is read: the request, Turnstile, a limit, or the database. */
export type FormRefusalCode = "invalid_request" | "turnstile_failed" | "rate_limited" | "unavailable";

/**
 * Why a submission was refused, in the codes the routes answer with. Each route declares the statuses those codes
 * carry, so the type says which ones its caller may see: only a booking can be too late for a window.
 */
export type Refusal<Code extends RefusalCode = RefusalCode> = DomainRefusal<Code>;

/**
 * The person a form is from, checked: their number as E.164 and their address's salted hash, null for a form inside
 * WhatsApp, which says no address; or why not.
 */
export type Checked =
  { readonly ok: true; readonly mobile: string; readonly ipHash: string | null } | Refusal<FormRefusalCode>;

/** Payment links, as a form asks for them. */
export interface FormLinks {
  /** Makes a hold's link and keeps it there (./hold-link.ts): Razorpay's address for it, or why there is none. */
  readonly make: (held: Omit<LinkAsked, "typedName">) => Promise<{ readonly url: string } | NoLink>;
  /** Lets a hold go, its link cancelled first where it has one (./held-bookings.ts). */
  readonly letGo: (holdId: string, reason: string) => Promise<LetGo>;
}

/** What booking from a form needs of the request it arrived in. */
export interface FormRequest {
  readonly db: D1Database;
  readonly queues: { readonly crm: Queue; readonly messages: Queue };
  readonly log: Logger;
  readonly requestId: string;
  readonly now: Date;
  /** Where the form is answered: a person made on staging with a test name is a test record. */
  readonly environment: EnvironmentName;
  /** Clients book, and the slot is held, only while consultations are self-serve (ADR 0045). */
  readonly selfServeBooking: boolean;
  /** The number, the Turnstile token and the day's limits per number and address, the same for both pages. */
  readonly checkPerson: (mobile: string, turnstileToken: string, name: string) => Promise<Checked>;
  /** Whether the WhatsApp code `codeId` proved this number (src/policy/number-proof.ts). */
  readonly provedNumber: (codeId: string | null, mobileE164: string) => Promise<boolean>;
  /** The address's coordinate, where Google places it to the building, or none (src/http/address-save.ts). */
  readonly pinOf: (address: Address, session: string | null) => Promise<AddressPin | null>;
  /** Sends a person's first address on to their Books customer and CRM lead, as saving it in the app does. */
  readonly syncContact: (personId: string) => Promise<void>;
  /** The payment links a service of their own patch is paid for by; null while nothing is paid online. */
  readonly links: FormLinks | null;
  /** Books the free hold the form made (src/http/book-hold.ts). It never throws, so the lead is recorded whatever comes of it. */
  readonly bookHold: (holdId: string) => Promise<void>;
  /** Reads the person's tasks before they book, so that bookHold records those the booking cleared (src/http/task-board.ts). */
  readonly tasksBefore: (personId: string) => Promise<void>;
  /** Google, to check the drives either side of the start before it is held; null where the routes provider is off. */
  readonly drives: DriveCheck | null;
  /** The visitor the site's cookie names, and their address and browser, for the lead's touch (ADR 0288). */
  readonly visit: VisitContext;
  /** Where the form is: on the site, or inside WhatsApp. */
  readonly via: "site" | "whatsapp";
}

/** Attributes the person to the invite they came with, a client's or a partner's, after what the form booked stands. */
export async function applyInvite(
  db: D1Database,
  input: {
    invite: AnyInvite | null;
    personId: string;
    via: Via;
    pincode: string;
    toldNotice: ToldNotice | null;
    now: Date;
  },
): Promise<{ readonly credits: boolean; readonly invite: InviteState }> {
  if (input.invite === null) return { credits: false, invite: "unknown" };
  if (isPartnerInvite(input.invite)) {
    const partner = await attributeToPartner(db, { ...input, invite: input.invite });
    if (partner.outcome === "fitted") return { credits: false, invite: "valid" };
    return { credits: partner.credits, invite: partner.lapsed ? "expired" : "valid" };
  }
  const attribution = await attribute(db, { ...input, invite: input.invite });
  if (attribution.outcome === "own_invite" || attribution.outcome === "fitted") {
    return { credits: false, invite: "valid" };
  }
  return { credits: attribution.credits, invite: attribution.lapsed ? "expired" : "valid" };
}

/**
 * What a new number is told of the invite it came with: its credits apply, unless it was held on the waitlist of an
 * area that launched more than 12 months ago. A number we know that joins a waitlist, which asks no code, is told the
 * same, whatever stands for it, so the waitlist never says that a number is known.
 */
export function inviteAsForANewNumber(
  invite: AnyInvite | null,
  waitlistLaunchedAt: string | null,
  now: Date,
): { readonly credits: boolean; readonly invite: InviteState } {
  if (invite === null) return { credits: false, invite: "unknown" };
  if (waitlistLaunchedAt !== null && inviteLapsed(new Date(waitlistLaunchedAt), now)) {
    return { credits: false, invite: "expired" };
  }
  // A partner may give the friend no visits of their own.
  return { credits: !isPartnerInvite(invite) || invite.friendVisits > 0, invite: "valid" };
}

/** The city a lead may name: the pincode's, where we have it as a city of ours. */
async function leadCity(db: D1Database, city: string): Promise<string | null> {
  const row = await db.prepare("SELECT name FROM cities WHERE name = ?1").bind(city).first<{ name: string }>();
  return row?.name ?? null;
}

/**
 * The lead behind a booking or a waitlist entry, which is what reaches the CRM.
 * Today's forms ask for neither the loss extent nor a rough window, so both may
 * be absent; the date it does have is the one the person booked.
 */
export async function recordLead(
  form: FormRequest,
  input: {
    personId: string;
    name: string;
    mobile: string;
    pincode: Pincode | null;
    lossExtent: LossExtent | null;
    date: string | null;
    attribution: LeadAttribution;
    /** The version of the notice on Google and Meta the form showed, where it showed one. */
    adNotice?: string | null;
    served: boolean;
    /** Whether a code proved the number, kept with the lead. */
    numberProved?: boolean;
    now: Date;
    eventId?: string;
    sourceUrl?: string | null;
  },
): Promise<string> {
  const { db, log, requestId } = form;
  const leadId = crypto.randomUUID();
  await saveBookingLead(db, {
    leadId,
    newPersonId: input.personId,
    name: input.name,
    testRecord: testRecordAtCreation(form.environment, input.name),
    mobileE164: input.mobile,
    city: input.pincode === null ? null : await leadCity(db, input.pincode.city),
    source: input.served ? "form" : "waitlist",
    lossExtent: input.lossExtent,
    proposedVisitDate: input.date,
    attribution: input.attribution,
    requestId,
    numberProved: input.numberProved ?? false,
    now: input.now,
  });
  const siteUrl = form.via === "site" ? `${PUBLIC_ORIGIN[form.environment]}/book` : null;
  await touchForLead(
    db,
    {
      leadId,
      personId: input.personId,
      visit: form.visit,
      via: form.via,
      attribution: input.attribution,
      adNotice: input.adNotice ?? null,
      now: input.now,
      also: [
        recordLeadConversionStatement(db, {
          eventId: input.eventId ?? crypto.randomUUID(),
          leadId,
          personId: input.personId,
          sourceUrl: input.sourceUrl === undefined ? siteUrl : input.sourceUrl,
          now: input.now,
        }),
      ],
    },
    log,
  );
  await enqueue(form.queues.crm, { lead_id: leadId, request_id: requestId }, { log, ifLost: "sweeper" });
  return leadId;
}

/** Sends a message written with the form's batch to the messaging queue. One the queue drops, the sweeper sends. */
export async function queueMessage(form: FormRequest, messageId: string): Promise<void> {
  await notifyMessage(form.queues.messages, { id: messageId, requestId: form.requestId }, form.log);
}
