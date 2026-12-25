// What a call may be told of its person's money (docs/decisions/0461-what-a-call-is-told.md): what is due, when they last
// paid and what for, and what they bought. What was paid is never said: a fit's payment is its price.

import { rupees } from "@maneman/web-kit/money";
import { PAYMENT_HELD, statusIn, visitOwnPayment, VISIT_LIVE } from "../../config/statuses.ts";
import { VISIT_TYPE_NAMES, type VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { heldToPayOf } from "../booking/held-bookings.ts";
import { owedPayments } from "../money/one-visit-money.ts";
import { daySaid } from "./day-said.ts";

const NOTHING = "nothing";

interface DueByUpi {
  readonly amount: number;
  readonly date: string;
  /** Whether the visit is over, with its payment not yet in. */
  readonly done: number;
}

/**
 * What a visit booked to be paid by UPI owes, while nothing of theirs has paid for it. One that is over and has a link
 * to pay by as well owes the one sum, which `owedPayments` tells.
 */
async function dueByUpi(db: D1Database, personId: string): Promise<DueByUpi[]> {
  const { results } = await db
    .prepare(
      `SELECT h.amount, a.window_start AS date, a.status = 'completed' AS done
       FROM appointments a JOIN slot_holds h ON h.appointment_id = a.id
       WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.window_start IS NOT NULL
         AND (${statusIn("a.status", VISIT_LIVE)} OR (a.status = 'completed' AND NOT EXISTS (
           SELECT 1 FROM payment_links l WHERE l.appointment_id = a.id AND l.add_on IS NULL AND l.paid_at IS NULL
             AND l.cancelled_at IS NULL)))
         AND h.pay_at_visit = 1 AND h.state = 'booked' AND h.amount > 0
         AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.appointment_id = a.id AND ${visitOwnPayment("p")}
           AND ${statusIn("p.status", PAYMENT_HELD)})
       ORDER BY a.window_start`,
    )
    .bind(personId)
    .all<DueByUpi>();
  return results.map((due) => ({ ...due, date: indiaDate(new Date(due.date)) }));
}

/**
 * Each thing due, as their app asks for it, and what it is for, never by the name of a patch. A visit done that was to be
 * paid by UPI is told as paid, with no sum: we have yet to enter it, and nobody is asked for it twice.
 */
export async function amountDue(db: D1Database, personId: string, now: Date): Promise<string> {
  const [owed, held, byUpi] = await Promise.all([
    owedPayments(db, personId, now),
    heldToPayOf(db, personId, now),
    dueByUpi(db, personId),
  ]);
  const forVisit = (amount: number, date: string) => `${rupees(amount)} for their visit of ${daySaid(date, now)}`;
  const all = [
    ...owed.map(({ purpose, amount, date }) =>
      purpose === "advance" ? `${rupees(amount)}, an advance on their fit` : forVisit(amount, date),
    ),
    ...held.map(
      ({ amount, type, date }) => `${rupees(amount)} to book their ${visitName(type)} of ${daySaid(date, now)}`,
    ),
    ...byUpi
      .filter(({ done }) => done === 0)
      .map(({ amount, date }) => `${rupees(amount)} to be paid at their visit on ${daySaid(date, now)}`),
  ];
  const paid = byUpi
    .filter(({ done }) => done === 1)
    .map(({ date }) => `their visit of ${daySaid(date, now)} was paid by UPI, not yet recorded by us`);
  return [...(all.length === 0 ? [NOTHING] : all), ...paid].join("; ");
}

const visitName = (type: VisitType): string => VISIT_TYPE_NAMES[type].toLowerCase();

interface Paid {
  readonly kind: string;
  readonly at: string;
  readonly type: VisitType | null;
  /** Whether it was the visit's own payment, and not an add-on's. */
  readonly own: number;
}

const OTHER_PAYMENTS: Readonly<Record<string, string>> = { late_fee: "a late fee", advance: "an advance on their fit" };

/** The day of their last payment that we hold, and what it was for. */
export async function lastPayment(db: D1Database, personId: string, now: Date): Promise<string> {
  const paid = await db
    .prepare(
      `SELECT p.kind, COALESCE(p.captured_at, p.created_at) AS at, a.type, (${visitOwnPayment("p")}) AS own
       FROM payments p LEFT JOIN appointments a ON a.id = p.appointment_id
       WHERE p.person_id = ?1 AND ${statusIn("p.status", PAYMENT_HELD)}
       ORDER BY 2 DESC LIMIT 1`,
    )
    .bind(personId)
    .first<Paid>();
  if (paid === null) return "never";
  const { kind, type, own } = paid;
  const forVisit = type === null ? "a visit" : `their ${visitName(type)}`;
  const what = OTHER_PAYMENTS[kind] ?? (own === 1 ? forVisit : "an add-on");
  return `${daySaid(indiaDate(new Date(paid.at)), now)}, for ${what}`;
}

interface Bought {
  readonly name: string;
  readonly at: string;
}

/** The names of what they bought, the newest first: fits and services done, patches made to order, and add-ons. */
export async function whatTheyBought(db: D1Database, personId: string, now: Date): Promise<string> {
  const [visits, orders, extras] = await db.batch<Bought>([
    db
      .prepare(
        `SELECT s.name, a.window_start AS at FROM appointments a JOIN services s ON s.kind = a.type AND s.tier = a.tier
         WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.status = 'completed' AND a.window_start IS NOT NULL
           AND a.type <> 'consultation'`,
      )
      .bind(personId),
    db
      .prepare(
        `SELECT s.name || ', made to order' AS name, o.paid_at AS at FROM custom_orders o
           JOIN services s ON s.kind = 'first_fit' AND s.tier = o.product
         WHERE o.person_id = ?1 AND o.paid_at IS NOT NULL AND o.refunded_at IS NULL`,
      )
      .bind(personId),
    db
      .prepare(
        `SELECT n.name, a.window_start AS at FROM appointments a JOIN appointment_add_ons d ON d.appointment_id = a.id
           JOIN add_ons n ON n.code = d.add_on
         WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.status = 'completed' AND a.window_start IS NOT NULL
           AND d.agreed_at IS NOT NULL AND d.removed_at IS NULL`,
      )
      .bind(personId),
  ]);
  const all = [visits, orders, extras].flatMap((found) => found?.results ?? []);
  const byDay = all.toSorted((one, other) => other.at.localeCompare(one.at));
  return byDay.length === 0
    ? NOTHING
    : byDay.map(({ name, at }) => `${name} (${daySaid(indiaDate(new Date(at)), now)})`).join("; ");
}
