// A payment or a refund, and a change to the free service visits, as the payments screens write them (Payments
// to the documents).

import { dayTime } from "@maneman/web-kit/plain-date";
import { clockOf, fullDate, indiaDate, listDate } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import type { BadgeTone } from "@maneman/ui/Badge";
import type { CreditLine, Entry, EntryDetail } from "../api.ts";
import { payments, VISIT_TYPES } from "../content.ts";
import { visitName } from "../lib/visit.ts";

type PaymentEntry = Extract<Entry, { kind: "payment" }>;
type PaymentDetail = Extract<EntryDetail, { kind: "payment" }>;
type OpenRefund = PaymentDetail["open_refunds"][number];

/** The visit's kind, else the kind being booked while there is no visit yet, else only that it was a payment. */
function paidFor(entry: Entry): string {
  if (entry.kind === "payment" && entry.purpose === "advance") return payments.advance;
  if (entry.custom_order) return payments.customOrder;
  if (entry.visit !== null) return visitName(entry.visit.type);
  if (entry.booking !== null) return VISIT_TYPES[entry.booking.type];
  return payments.payment;
}

/** What it paid for, or its late fee. */
export function entryWhat(entry: Entry): string {
  const what = paidFor(entry);
  return entry.kind === "payment" && entry.purpose === "late_fee" ? payments.lateFeeOf(what) : what;
}

/** The row's name and the page's title: a refund is a refund, never another payment. */
export const entryTitle = (entry: Entry) => (entry.kind === "refund" ? payments.refund : entryWhat(entry));

/** A method as a list line writes it (short) or a detail row does (long): "card", "Card". */
export function methodName(method: string | null, form: "short" | "long"): string | null {
  if (method === null) return null;
  const names = payments.methods[method];
  return names === undefined ? method : names[form === "short" ? 0 : 1];
}

/** Where a refund goes, as "back to your …" says it: "UPI", "card", "bank account". */
export function refundDestination(method: string | null): string | null {
  if (method === null) return null;
  return payments.refundTo[method] ?? methodName(method, "short");
}

/** A payment's method as the list's meta line names it: "UPI", "card". */
function methodLine(entry: PaymentEntry): string | null {
  return methodName(entry.method, "short");
}

/**
 * The list's line under the name: "22 Aug · UPI · for 30 Aug", "22 Aug · UPI" for UPI at the visit; for a refund what it gave back, "14 Sep · First fit"; and for a
 * visit the client was not home for, "19 Sep · not home, we waited 16 min".
 */
export function entryMeta(entry: Entry, thisYear: number): string {
  const date = listDate(entry.date, thisYear);
  if (entry.kind === "refund") return `${date} · ${entryWhat(entry)}`;
  if (entry.no_show !== null) return `${date} · ${payments.noShow.meta(entry.no_show)}`;
  const method = methodLine(entry);
  // Paid ahead, as every visit is: the visit's own day beside the day it was paid, so neither reads as the other.
  const forVisit =
    entry.visit !== null && entry.visit.date !== entry.date
      ? payments.forVisit(listDate(entry.visit.date, thisYear))
      : null;
  return [date, entry.hair_system, method, forVisit].filter((part) => part !== null).join(" · ");
}

/** The main figure: what was paid, GST included, or for a refund the money coming back, "+ Rs. 1,000". */
export const entryAmount = (entry: Entry) =>
  entry.kind === "refund" ? payments.moneyBack(rupees(entry.amount)) : rupees(entry.amount);

/** A charge's evidence: "You cancelled at 9:14 am, for a visit at 10:00 am", "on Sun 16 Aug, 3:35 pm" on different days. */
export function chargeEvidence(charge: NonNullable<Extract<Entry, { kind: "payment" }>["charge"]>): string {
  const sameDay = indiaDate(charge.at) === indiaDate(charge.visit_started_at);
  const when = (instant: string) => (sameDay ? `at ${clockOf(instant)}` : `on ${dayTime(instant)}`);
  return payments.evidence(charge.change, when(charge.at), when(charge.visit_started_at));
}

/**
 * "Paid", "Refund processing", "Charged"; on the entry's own page, with how long a refund takes. A visit the client
 * was not home for is charged once ops charge it, and otherwise paid, with where the ruling stands.
 */
export function entryStatus(entry: Entry, withSpeed = false): string {
  if (entry.kind === "payment" && entry.charge !== null && entry.status === "captured") return payments.charged;
  if (entry.kind === "payment" && entry.no_show !== null && entry.status === "captured") {
    return entry.no_show.decision === "charged"
      ? payments.charged
      : `${payments.status.captured} · ${payments.noShow.decision[entry.no_show.decision]}`;
  }
  if (entry.kind === "refund" && entry.made_again) return payments.refundMadeAgain;
  const status = payments.status[entry.status];
  const speed =
    entry.kind === "refund" && entry.status === "created" && entry.speed !== null
      ? payments.speed[entry.speed]
      : undefined;
  return withSpeed && speed !== undefined ? `${status} · ${speed}` : status;
}

/**
 * A state's tone in the list: paid is done, refunded asks nothing more, a refund on its way is to watch, one delayed
 * went wrong, and one made again is neither, as its new entry says how it goes.
 */
export function entryTone(entry: Entry): BadgeTone {
  if (entry.kind === "refund") {
    if (entry.status === "processed" || entry.made_again) return "neutral";
    return entry.status === "failed" ? "error" : "attention";
  }
  if (entry.charge !== null || entry.no_show !== null) return "neutral";
  if (entry.status === "refunded" || entry.status === "partially_refunded") return "neutral";
  return entry.status === "captured" ? "done" : "attention";
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days from one India date (YYYY-MM-DD) to another. */
const daysFrom = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** Razorpay's normal refund is 5 to 7 working days: ten days take in any weekend and holiday among them. */
const REFUND_DAYS = 10;

/** Whether a refund made on a day has outrun its working days. */
const isPastDue = (refund: { readonly date: string; readonly status: string }, today: string) =>
  refund.status === "created" && daysFrom(refund.date, today) > REFUND_DAYS;

/** A refund still processing after its working days, which the client should hear is late. */
export function refundIsLate(entry: Entry, today: string): boolean {
  return entry.kind === "refund" && isPastDue(entry, today);
}

/** A refund on its payment's page, beside "Paid": "Rs. 47,200 processing · 5 to 7 working days", or that it is delayed. */
export function openRefundLine(refund: OpenRefund, today: string): string {
  const amount = rupees(refund.amount);
  if (refund.status === "failed") return payments.openRefund.delayed(amount);
  const takes = refund.speed === null ? undefined : payments.speed[refund.speed];
  const wait = isPastDue(refund, today) ? payments.openRefund.late : takes;
  return [payments.openRefund.processing(amount), wait].filter((part) => part !== undefined).join(" · ");
}

/**
 * What a payment's missing invoice says, by where its visit stands (content.ts, payments.unavailable): an
 * invoice is raised once the visit is done, is usually there within the hour, and a day on is late. A booking
 * still being made has no visit yet, so its invoice comes after the visit. A custom order's visit is its fit.
 */
export function missingInvoice(entry: PaymentDetail, today: string): "invoiceAfterVisit" | "invoice" | "invoiceLate" {
  if (entry.documents.invoice_comes === "after_visit" || entry.booking?.under_way === true) return "invoiceAfterVisit";
  const visited = entry.visit?.date ?? entry.documents.fitted_on;
  if (visited === null) return "invoiceLate";
  const since = daysFrom(visited, today);
  if (since < 0) return "invoiceAfterVisit";
  return since <= 1 ? "invoice" : "invoiceLate";
}

/**
 * Whether the visit's invoice is this payment's, issued or still to come. It is never a charge's or a no-show's
 * (the visit did not happen), a late fee's (not the visit) or an advance's (its fit's is the balance's). One already
 * issued stays, even once the payment is refunded in full under the guarantee. Otherwise none comes for a payment
 * refunded in full, a custom order whose refund is on its way, or a booking refunded or let go before it became a visit.
 */
function invoiceComes(entry: PaymentDetail): boolean {
  if (entry.charge !== null || entry.no_show !== null) return false;
  if (entry.purpose === "late_fee" || entry.purpose === "advance") return false;
  if (entry.documents.invoice !== null) return true;
  if (entry.status === "refunded" || entry.documents.invoice_comes === "never") return false;
  if (entry.visit === null && entry.booking !== null && !entry.booking.under_way) return false;
  return true;
}

/** A payment's documents: the visit's invoice, where it is the payment's, and the receipt. */
export function documentsOf(entry: PaymentDetail): ("invoice" | "receipt")[] {
  return invoiceComes(entry) ? ["invoice", "receipt"] : ["receipt"];
}

/** A payment or refund, or a change to the credits, as one row of the Payments list. */
export type PaymentsRow =
  | { readonly kind: "entry"; readonly date: string; readonly entry: Entry }
  | { readonly kind: "credit"; readonly date: string; readonly line: CreditLine };

/**
 * The payments and the credits' changes as one list, newest first, as Payments lists a visit a credit covered
 * among the payments. The sort keeps each list's own order, and on the same day a payment comes first.
 */
export function paymentsAndCredits(entries: readonly Entry[], credits: readonly CreditLine[]): PaymentsRow[] {
  const rows: PaymentsRow[] = [
    ...entries.map((entry) => ({ kind: "entry" as const, date: entry.date, entry })),
    ...credits.map((line) => ({ kind: "credit" as const, date: line.date, line })),
  ];
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

/** What a credit's row is about: the visit it paid for, or the credits themselves. */
export const creditWhat = (line: CreditLine) =>
  line.visit === null ? payments.credits.title : visitName(line.visit.type);

/** Where visits added came from: an invite's by which side of it the client was, else the source. */
function addedFrom(line: CreditLine): string {
  if (line.referral_side !== null) return payments.credits.from[line.referral_side];
  return payments.credits.from[line.source ?? "ops"];
}

/** The list's line under the name: "25 Jul · free service visit", "19 Sep · your friend was fitted". */
export function creditMeta(line: CreditLine, thisYear: number): string {
  const date = listDate(line.date, thisYear);
  if (line.no_show !== null) return `${date} · ${payments.noShow.meta(line.no_show)}`;
  if (line.event === "added") return `${date} · ${addedFrom(line)}`;
  return `${date} · ${payments.credits.meta[line.event]}`;
}

export const creditStatus = (line: CreditLine) => payments.credits.status[line.event];

/** The figures a credit's row shows: Rs. 0 for a visit it covered, as Payments does, and the credits it moved. */
export function creditAmount(line: CreditLine): { amount: string | null; count: string } {
  return {
    amount: line.visit === null ? null : rupees(0),
    count: payments.credits.count(Math.abs(line.visits)),
  };
}

/** What a WhatsApp asking for a document names: the reference, else the entry and its date. */
export function entryNamed(entry: Entry): string {
  if (entry.kind === "payment" && entry.reference !== null) return entry.reference;
  const what = entry.kind === "refund" ? payments.refundOf(entryWhat(entry)) : entryWhat(entry);
  return `${what.toLowerCase()} on ${fullDate(entry.date)}`;
}
