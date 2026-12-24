// A visit message's text, written from the visit as it stands when it is sent (./visit-messages.ts): a booking, the
// reminder, a move, a cancel, the technician's arrival, and ops' ruling on a no-show or on its dispute.

import { rupees } from "@maneman/web-kit/money";
import { MINUTE_MS } from "../../lib/durations.ts";
import { shortDate } from "@maneman/web-kit/dates";
import type { TemplateName } from "../../config/message-templates.ts";
import type { Charge } from "../../policy/moving-a-visit.ts";
import { isTransactional } from "../../policy/consents.ts";
import { firstNameOf } from "../../lib/names.ts";
import { indiaDate, indiaTime } from "../../lib/india-time.ts";
import { minutesBetween } from "../../lib/durations.ts";
import { timeRange } from "../../lib/time-range.ts";
import { ONE_VISIT_NAME, type VisitType, VISIT_TYPE_NAMES } from "../../config/visit-types.ts";
import { PAYMENT_HELD, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import type { BookingWindow } from "../../config/scheduling.ts";
import { type NoShowDecision, type DisputeRuling, WAIVER_GIVES_BACK, type Waiver } from "../../policy/no-show.ts";
import { creditSpentOn } from "../visits/visit-facts.ts";
import { latestArrival } from "../visits/check-ins.ts";
import { askedInReminder, hasHairQuestions } from "../visits/hair-questions.ts";
import { firstOwnPatchSql } from "../visits/own-patch-messages.ts";
import { consentGiven } from "../privacy/consents.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { codeOnVisit } from "../money/discount-code-uses.ts";
import type { SlotSchedule } from "../booking/slot-times.ts";
import { windowTimesOf } from "../../policy/slot-times.ts";
import { tooEarlyToArrive } from "../../policy/phone-clock.ts";
import { hindiRefundTo, hindiVisitParams, type HindiParams } from "../../policy/hindi-messages.ts";
import type { OneVisitState } from "../../policy/one-visit.ts";
import type { AppointmentStatus } from "../visits/visit-status.ts";
import { visitBegun } from "../visits/visit-begun.ts";
import type { VisitMessageKind } from "./visit-messages.ts";

/**
 * The statuses in which each kind is still true of the visit. Most are about a visit still booked; a cancel and a
 * no-show are about one that no longer is, and the technician's arrival may already have started the visit.
 */
const STILL_TRUE_WHILE: Readonly<Record<VisitMessageKind, readonly AppointmentStatus[] | "any">> = {
  consultation_confirmation: ["scheduled", "dispatched"],
  payment_receipt: ["scheduled", "dispatched"],
  nothing_to_pay: ["scheduled", "dispatched", "in_progress", "completed"],
  visit_reminder: ["scheduled", "dispatched"],
  reschedule_confirmation: ["scheduled", "dispatched"],
  visit_moved: ["scheduled", "dispatched"],
  cancel_confirmation: "any",
  visit_cancelled: "any",
  arrival_notice: ["scheduled", "dispatched", "in_progress"],
  no_show_decided: "any",
  no_show_dispute_ruled: "any",
  consultation_soon: ["scheduled", "dispatched"],
  hair_questions: ["scheduled", "dispatched"],
};

/**
 * What the ruling on a no-show says, by the ruling and by what the client paid ahead. A charge says what it kept and
 * what goes back, as the ruling recorded them (no_show_cases.kept_amount and refund_amount); one charged before a
 * charge recorded them kept what was paid, as a cancel inside 24 hours does. A waiver says what it gave back, as the
 * ruling kept it (no_show_cases.waiver_payment and waiver_credit): it refunds the payment and returns the credit,
 * and ops may set it otherwise (src/policy/no-show.ts). A waiver ruled
 * before the ruling kept it gave both back. A credit given back says so only where the ledger holds it back: a grant
 * expired or clawed back since the visit could not take it.
 */
const CHARGED_TEMPLATES = {
  payment: "no_show_charged_paid_v1",
  credit: "no_show_charged_credit_v1",
  nothing: "no_show_missed_v2",
} as const;

function waivedTemplate(paid: PaidAhead["kind"], waiver: Waiver, credit: VisitCredit): TemplateName {
  if (paid === "payment") return waiver.payment === "refunded" ? "no_show_waived_refund_v1" : "no_show_waived_paid_v1";
  if (paid === "nothing") return "no_show_waived_v2";
  if (waiver.credit === "spent") return "no_show_waived_credit_v2";
  return credit === "restored" ? "no_show_waived_credit_back_v1" : "no_show_waived_credit_gone_v1";
}

const stillTrue = (kind: VisitMessageKind, status: AppointmentStatus): boolean =>
  STILL_TRUE_WHILE[kind] === "any" || STILL_TRUE_WHILE[kind].includes(status);

/** From one time to another, as "11:30" and "12:00". */
interface Hours {
  readonly start: string;
  readonly end: string;
}

/**
 * When the technician arrives, from the visit's start to the end of its arrival window
 * (docs/decisions/0210-booking-by-start-time.md).
 */
export const arrivalHours = (start: Date, arrivalMinutes: number): Hours => ({
  start: indiaTime(start),
  end: indiaTime(new Date(start.getTime() + arrivalMinutes * MINUTE_MS)),
});

/** A day's window, by the times in force that day. */
export const hoursOfWindow = (date: string, window: BookingWindow, schedule: SlotSchedule): Hours =>
  windowTimesOf(schedule.on(date))[window];

/** What a message calls a consultation and fit in one visit while it is still to happen (ADR 0105). */
const ONE_VISIT_WORDS = ONE_VISIT_NAME.toLowerCase();
/** Who comes, whom no WhatsApp message names (docs/decisions/0420-the-demo-and-the-hair-patch.md). */
export const YOUR_TECHNICIAN = "your technician";
/** The same where the sentence starts with them, as a no-show's ruling does. */
const YOUR_TECHNICIAN_FIRST = "Your technician";
/** Where a refund goes back to, by the payment's method, as a message names it. */
export const DESTINATIONS: Readonly<Record<string, string>> = { upi: "UPI", card: "card", netbanking: "bank account" };

/** What a message says, with its params that Hindi says differently: none, `{}`, where they are names and amounts. */
export type Composed =
  | { readonly template: TemplateName; readonly params: string[]; readonly hindi: HindiParams }
  | { readonly skip: string };
/** What a visit's message says before its Hindi, which `composeVisitText` gives every one alike. */
type VisitText = { readonly template: TemplateName; readonly params: string[] } | { readonly skip: string };
/** Why a message about a visit was skipped when the client never agreed to them; the no-show queue reads it back. */
export const NO_VISITS_CONSENT = "no consent to WhatsApp about visits";
/**
 * A composed message as it may go: as it is with the client's consent to WhatsApp about visits, or without it when it
 * is a receipt or a refund. Anything else without that consent is skipped for the want of it.
 */
export async function underVisitsConsent(db: D1Database, personId: string, composed: Composed): Promise<Composed> {
  if (await consentGiven(db, personId, "whatsapp_visits")) return composed;
  if ("template" in composed && isTransactional(composed.template)) return composed;
  return { skip: NO_VISITS_CONSENT };
}

/** Why an arrival or a no-show's ruling is not told: the check-in came before a technician may check in. */
const ARRIVED_TOO_EARLY = "the check-in came before the earliest check-in";
/** The visit a check-in is held against: its booked start, and the technician it is on. */
interface VisitArrivedAt {
  readonly id: string;
  readonly technicianId: string | null;
  readonly start: Date;
}

/** Whether the visit's technician's check-in reached us before the earliest check-in ops allow. */
async function arrivedTooEarly(db: D1Database, visit: VisitArrivedAt): Promise<boolean> {
  if (visit.technicianId === null) return false;
  const arrival = await latestArrival(db, { id: visit.id, technicianId: visit.technicianId });
  if (arrival === null) return false;
  const { phoneClock } = await readOpsInputs(db, arrival.receivedAt);
  return tooEarlyToArrive(arrival.receivedAt, visit.start, phoneClock);
}

/** That the technician is at the door, told only of a check-in made in time. */
async function arrivalMessage(db: D1Database, visit: VisitArrivedAt, params: string[]): Promise<VisitText> {
  if (await arrivedTooEarly(db, visit)) return { skip: ARRIVED_TOO_EARLY };
  return { template: "technician_arrived_v1", params };
}

/** What a queued message about a visit says, as the visit stands now; or why it is not sent. */
export async function composeVisitMessage(
  db: D1Database,
  kind: VisitMessageKind,
  appointmentId: string,
  personId: string,
): Promise<Composed> {
  return underVisitsConsent(db, personId, await composeVisitText(db, kind, appointmentId, personId));
}

/**
 * A one visit's booking confirmation where its client approves and pays for the fit in the app before it starts
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md); any other message as it is.
 */
export const paidInApp = (composed: Composed, paysInApp: boolean): Composed =>
  paysInApp && "template" in composed && composed.template === "one_visit_booked_v3"
    ? { ...composed, template: "one_visit_booked_v4" }
    : composed;

async function composeVisitText(
  db: D1Database,
  kind: VisitMessageKind,
  appointmentId: string,
  personId: string,
): Promise<Composed> {
  const visit = await db
    .prepare(
      `SELECT a.type, a.one_visit, a.window_start, a.status, a.technician_id, p.name,
         ${firstOwnPatchSql("a")} AS own_patch
       FROM appointments a JOIN people p ON p.id = a.person_id
       WHERE a.id = ?1 AND a.person_id = ?2 AND a.deleted_at IS NULL`,
    )
    .bind(appointmentId, personId)
    .first<{
      type: VisitType | null;
      one_visit: OneVisitState | null;
      window_start: string | null;
      status: AppointmentStatus;
      technician_id: string | null;
      name: string;
      own_patch: number;
    }>();
  if (visit === null) return { skip: "no such visit" };
  if (visit.type === null || visit.window_start === null) return { skip: "the visit has no type or time" };
  if (!stillTrue(kind, visit.status)) return { skip: "the visit is no longer booked" };

  const start = new Date(visit.window_start);
  const oneVisit = visit.one_visit === "booked";
  const hours = arrivalHours(start, (await readOpsInputs(db, start)).bookingRules.arrival);
  const params = [
    firstNameOf(visit.name),
    oneVisit ? ONE_VISIT_WORDS : VISIT_TYPE_NAMES[visit.type].toLowerCase(),
    shortDate(indiaDate(start)),
    timeRange(hours.start, hours.end),
    YOUR_TECHNICIAN,
    "",
    "",
    "",
  ];
  const composed = await textOf(db, kind, { ...visit, id: appointmentId, personId, start }, params);
  if ("skip" in composed) return composed;
  const hindi = hindiVisitParams({ type: visit.type, oneVisit, date: indiaDate(start), hours });
  return { ...composed, hindi: { ...hindi, ...hindiRefundTo(8, composed.params[7]) } };
}

/** What a message of its kind says of the visit, with a visit's params. */
async function textOf(
  db: D1Database,
  kind: VisitMessageKind,
  visit: {
    readonly id: string;
    readonly personId: string;
    readonly type: VisitType | null;
    readonly one_visit: OneVisitState | null;
    readonly technician_id: string | null;
    /** 1 for our first service of their own hair patch, whose booking and reminder have words of their own. */
    readonly own_patch: number;
    readonly start: Date;
  },
  params: string[],
): Promise<VisitText> {
  const { id: appointmentId, start } = visit;
  if (kind === "consultation_confirmation") {
    // A one visit's paid in the app instead where PAY_BEFORE_FIT is on: paidInApp.
    return { template: visit.one_visit === null ? "consultation_booked_v1" : "one_visit_booked_v3", params };
  }
  if (kind === "nothing_to_pay") return { template: "visit_fitted_code_v4", params };
  if (kind === "visit_reminder") {
    if (visit.own_patch === 1) return { template: "own_patch_reminder_v1", params };
    const asks = await askedInReminder(db, visit);
    return { template: asks ? "visit_reminder_questions_v1" : "visit_reminder_v1", params };
  }
  if (kind === "consultation_soon") return { template: "consultation_soon_v1", params };
  if (kind === "hair_questions") return questionsMessage(db, visit.personId, params);
  const arrivedAt = { id: appointmentId, technicianId: visit.technician_id, start };
  if (kind === "arrival_notice") return arrivalMessage(db, arrivedAt, params);
  if (kind === "no_show_decided") return noShowRuling(db, arrivedAt, params);
  if (kind === "no_show_dispute_ruled") return disputeRuling(db, appointmentId, params);
  // A move, whether the client made it or ops did: the same words, the visit's new window.
  if (kind === "reschedule_confirmation" || kind === "visit_moved") return { template: "visit_moved_v1", params };
  if (kind === "payment_receipt") {
    const payment = await db
      .prepare(
        `SELECT amount, reference FROM payments WHERE appointment_id = ?1 AND ${visitOwnPayment("payments")} AND status = 'captured'
         ORDER BY captured_at LIMIT 1`,
      )
      .bind(appointmentId)
      .first<{ amount: number; reference: string | null }>();
    if (payment === null) return bookedWithNothingPaid(db, appointmentId, params);
    if (payment.reference === null) return { skip: "the payment has no reference yet" };
    // Without their consent to messages about visits only a receipt may go, which those words are not.
    if (visit.own_patch === 1 && (await consentGiven(db, visit.personId, "whatsapp_visits")))
      return { template: "own_patch_booked_v1", params };
    params[5] = rupees(payment.amount);
    params[6] = payment.reference;
    return { template: "visit_booked_v1", params };
  }
  return cancelMessage(db, appointmentId, params);
}

/** The questions before the visit, unless the client has answered them since. */
async function questionsMessage(db: D1Database, personId: string, params: string[]): Promise<VisitText> {
  if (!(await hasHairQuestions(db, personId))) return { skip: "nothing left to ask the client" };
  return { template: "hair_questions_v1", params };
}

/** A cancel, the client's own or one ops made: what goes back, and whether the credit it used comes back. */
async function cancelMessage(db: D1Database, appointmentId: string, params: string[]): Promise<VisitText> {
  const cancelled = await db
    .prepare(
      `SELECT c.refund_amount, c.notice, c.ops_terms, p.method,
         c.created_at > a.window_end AND NOT ${visitBegun("a")} AS missed
       FROM visit_changes c JOIN appointments a ON a.id = c.appointment_id
       LEFT JOIN payments p ON p.id = c.payment_id
       WHERE c.appointment_id = ?1 AND c.kind = 'cancelled'`,
    )
    .bind(appointmentId)
    .first<{
      refund_amount: number;
      notice: "free" | "late";
      ops_terms: "free" | "client" | null;
      method: string | null;
      missed: number;
    }>();
  if (cancelled === null) return { skip: "the visit was not cancelled" };
  // Nobody came, so it is ours to put right: the client hears so, rather than of an ordinary cancel.
  if (cancelled.missed === 1 && cancelled.refund_amount === 0) return { template: "visit_missed_by_us_v1", params };
  const credit = await creditOfVisit(db, appointmentId);
  if (credit === "restored") return { template: "visit_cancelled_credit_v1", params };
  // Kept under the client's late terms, or drawn on a grant that has since expired or been clawed back.
  if (credit === "kept") {
    const keptAsLate = cancelled.notice === "late" && cancelled.ops_terms !== "free";
    return { template: keptAsLate ? "visit_cancelled_credit_lost_v2" : "visit_cancelled_credit_gone_v1", params };
  }
  if (cancelled.refund_amount === 0) return { template: "visit_cancelled_v2", params };
  params[5] = rupees(cancelled.refund_amount);
  params[7] = DESTINATIONS[cancelled.method ?? ""] ?? "payment method";
  return { template: "visit_cancelled_refund_v1", params };
}

/** What the client paid for a visit ahead of it: a payment, with what is left of it, a credit, or nothing. */
type PaidAhead =
  | { readonly kind: "payment"; readonly amount: number; readonly method: string | null }
  | { readonly kind: "credit" }
  | { readonly kind: "nothing" };

async function paidAhead(db: D1Database, appointmentId: string): Promise<PaidAhead> {
  const payment = await db
    .prepare(
      `SELECT amount - refunded_amount AS amount, method FROM payments
       WHERE appointment_id = ?1 AND ${visitOwnPayment("payments")} AND ${statusIn("status", PAYMENT_HELD)}
       ORDER BY captured_at LIMIT 1`,
    )
    .bind(appointmentId)
    .first<{ amount: number; method: string | null }>();
  if (payment !== null) return { kind: "payment", amount: payment.amount, method: payment.method };
  return (await paidWithCredit(db, appointmentId)) ? { kind: "credit" } : { kind: "nothing" };
}

/** Where a refund of the visit's payment goes, as a message names it: "UPI". */
async function refundDestination(db: D1Database, appointmentId: string): Promise<string> {
  const payment = await db
    .prepare(
      `SELECT method FROM payments WHERE appointment_id = ?1 AND ${visitOwnPayment("payments")} ORDER BY captured_at LIMIT 1`,
    )
    .bind(appointmentId)
    .first<{ method: string | null }>();
  return DESTINATIONS[payment?.method ?? ""] ?? "payment method";
}

/**
 * A booking's receipt with no payment behind it: a visit a credit paid for, one a discount code made free, or one
 * paid by UPI at the visit, which is told it is booked as a paid one is (docs/decisions/0108-discount-codes.md). A
 * prepaid visit with a code is booked only once paid, so a code on a visit with no payment is one that left nothing
 * to pay.
 */
async function bookedWithNothingPaid(db: D1Database, appointmentId: string, params: string[]): Promise<VisitText> {
  if (await paidWithCredit(db, appointmentId)) return { template: "visit_booked_credit_v1", params };
  if ((await codeOnVisit(db, appointmentId)) !== null) return { template: "visit_booked_code_v1", params };
  const atVisit = await dueAtTheVisit(db, appointmentId);
  if (atVisit !== null) {
    params[5] = rupees(atVisit);
    return { template: "visit_booked_at_visit_v1", params };
  }
  return { skip: "no captured payment for the visit" };
}

/** What a visit ops booked to be paid by UPI at the visit asks for (docs/decisions/0209); null for any other. */
async function dueAtTheVisit(db: D1Database, appointmentId: string): Promise<number | null> {
  const hold = await db
    .prepare("SELECT amount FROM slot_holds WHERE appointment_id = ?1 AND pay_at_visit = 1 AND state = 'booked'")
    .bind(appointmentId)
    .first<{ amount: number }>();
  return hold?.amount ?? null;
}

/** Whether a service-visit credit paid for the visit. */
async function paidWithCredit(db: D1Database, appointmentId: string): Promise<boolean> {
  const credit = await db
    .prepare(`SELECT ${creditSpentOn("?1")} AS spent`)
    .bind(appointmentId)
    .first<{ spent: number }>();
  return credit?.spent === 1;
}

/** A charge as its ruling recorded it, in paise: what it kept of the payment, and what goes back. */
interface RecordedCharge {
  readonly charge: Charge;
  readonly kept: number;
  readonly refund: number;
}

/**
 * What a charge says: what it kept and what goes back, or that it spent the credit. A charge of nothing gave both
 * back, and says so as a waiver that gives them does, the credit only where the ledger holds it back.
 */
async function chargedMessage(
  db: D1Database,
  appointmentId: string,
  charge: RecordedCharge,
  params: string[],
): Promise<VisitText> {
  if (charge.kept + charge.refund === 0) {
    const credit = await creditOfVisit(db, appointmentId);
    if (credit === "none") return { template: "no_show_missed_v2", params };
    if (charge.charge !== "nothing") return { template: "no_show_charged_credit_v1", params };
    return {
      template: credit === "restored" ? "no_show_waived_credit_back_v1" : "no_show_waived_credit_gone_v1",
      params,
    };
  }
  params[7] = await refundDestination(db, appointmentId);
  if (charge.kept === 0) {
    params[5] = rupees(charge.refund);
    return { template: "no_show_waived_refund_v1", params };
  }
  params[5] = rupees(charge.kept);
  if (charge.refund === 0) return { template: "no_show_charged_paid_v1", params };
  // The tenth param, which only this template takes.
  params.push(rupees(charge.refund));
  return { template: "no_show_charged_fee_v1", params };
}

/**
 * The ruling on a visit the client was not home for: how long we waited, and what became of what they paid. Never
 * told of a check-in made before a technician may check in, which was no arrival for this visit.
 */
async function noShowRuling(db: D1Database, visit: VisitArrivedAt, params: string[]): Promise<VisitText> {
  if (await arrivedTooEarly(db, visit)) return { skip: ARRIVED_TOO_EARLY };
  const appointmentId = visit.id;
  const ruling = await db
    .prepare(
      `SELECT decision, wait_started_at, COALESCE(closed_at, wait_ends_at) AS ended_at, waiver_payment, waiver_credit,
         charge, kept_amount, refund_amount
       FROM no_show_cases WHERE appointment_id = ?1 ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(appointmentId)
    .first<{
      decision: NoShowDecision;
      wait_started_at: string;
      ended_at: string;
      waiver_payment: Waiver["payment"] | null;
      waiver_credit: Waiver["credit"] | null;
      charge: Charge | null;
      kept_amount: number | null;
      refund_amount: number | null;
    }>();
  if (ruling === null || ruling.decision === "undecided") return { skip: "ops have not ruled on it" };
  params[4] = YOUR_TECHNICIAN_FIRST;
  // The ninth param, which only these templates take.
  params.push(String(minutesBetween(ruling.wait_started_at, ruling.ended_at)));
  if (ruling.charge !== null && ruling.kept_amount !== null && ruling.refund_amount !== null) {
    const charge = { charge: ruling.charge, kept: ruling.kept_amount, refund: ruling.refund_amount };
    return chargedMessage(db, appointmentId, charge, params);
  }
  const paid = await paidAhead(db, appointmentId);
  if (paid.kind === "payment") {
    params[5] = rupees(paid.amount);
    params[7] = DESTINATIONS[paid.method ?? ""] ?? "payment method";
  }
  if (ruling.decision === "charged") return { template: CHARGED_TEMPLATES[paid.kind], params };
  const waiver = {
    payment: ruling.waiver_payment ?? WAIVER_GIVES_BACK.payment,
    credit: ruling.waiver_credit ?? WAIVER_GIVES_BACK.credit,
  };
  return { template: waivedTemplate(paid.kind, waiver, await creditOfVisit(db, appointmentId)), params };
}

/**
 * Ops' ruling on the client's dispute of a no-show's charge: refunded, with what goes back, or upheld. The credit is
 * back only where the ledger holds it back: a grant expired or clawed back since the visit could not take it.
 */
async function disputeRuling(db: D1Database, appointmentId: string, params: string[]): Promise<VisitText> {
  const dispute = await db
    .prepare(
      `SELECT d.ruling, n.kept_amount FROM no_show_disputes d JOIN no_show_cases n ON n.id = d.case_id
       WHERE n.appointment_id = ?1 ORDER BY d.created_at DESC LIMIT 1`,
    )
    .bind(appointmentId)
    .first<{ ruling: DisputeRuling | null; kept_amount: number | null }>();
  const ruling = dispute?.ruling ?? null;
  if (ruling === null) return { skip: "ops have not ruled on the dispute" };
  if (ruling === "upheld") return { template: "no_show_dispute_upheld_v1", params };
  const kept = dispute?.kept_amount ?? 0;
  if (kept === 0) {
    const credit = await creditOfVisit(db, appointmentId);
    return {
      template: credit === "restored" ? "no_show_dispute_credit_back_v1" : "no_show_dispute_credit_gone_v1",
      params,
    };
  }
  params[5] = rupees(kept);
  params[7] = await refundDestination(db, appointmentId);
  return { template: "no_show_dispute_refunded_v1", params };
}

/** What became of the credit a visit was paid with: back in the balance, kept, or none was used. */
type VisitCredit = "restored" | "kept" | "none";
/**
 * What became of the credit a visit was paid with, as the ledger holds it: a cancel or a ruling that gives it back
 * writes its restore only where the grant can still take it.
 */
export async function creditOfVisit(db: D1Database, appointmentId: string): Promise<VisitCredit> {
  const used = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM credit_ledger WHERE kind = 'restore' AND source_id = ?1) AS restored
       FROM credit_ledger WHERE kind = 'redeem' AND source_id = ?1`,
    )
    .bind(appointmentId)
    .first<{ restored: number }>();
  if (used === null) return "none";
  return used.restored === 1 ? "restored" : "kept";
}
