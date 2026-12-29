// A discount code entered on a booking (docs/decisions/0108-discount-codes.md; the rules are
// src/policy/discount-codes.ts). It is entered while the booking's price is still open: by the client on their hold
// at the app's pay step, or on the site's form for a consultation and fit in one visit (src/domain/money/discount-code-holds.ts);
// by the technician on a one visit before its payment link is made; by ops on a visit not yet paid for, linked or
// invoiced. A booking takes one code.
//
// Each time a code is entered is a use, and every use is kept: one taken off its booking is marked removed. What a
// use takes off is fixed once the price is known: as it is entered, on a hold or on a visit whose service is priced;
// at the payment link, for a one visit, whose product the client chooses at the visit. The hold, the link, the payment
// and the invoice then carry the discounted price. A code entered on a visit, and taken off it, is
// ./discount-code-visits.ts.

import { indiaDate } from "../../lib/india-time.ts";
import {
  amountOff,
  codeRefusal,
  creditComesFirst,
  discounted,
  normalisedCode,
  type CodeBooking,
  type CodeRefusal,
  type DiscountKind,
  type DiscountTerms,
} from "../../policy/discount-codes.ts";
import { type AuditActor } from "../platform/audit.ts";
import { spendableCredits } from "./credits.ts";
import { CODE_COLUMNS, coversOf, standing, termsOf, type CodeRow } from "./discount-codes.ts";
import { type Price } from "./price-book.ts";
import { requestedCode } from "./requested-codes.ts";
import { PAYMENT_TAKEN, statusIn, visitOwnPayment } from "../../config/statuses.ts";

/** Who entered a code on a booking. */
type GivenBy = "client" | "technician" | "ops";

/** Ops, by the Access identity behind the call, which their audit entry names. */
export interface ByOps {
  readonly kind: "ops";
  readonly actor: AuditActor;
}

/** The client or the technician, by their ID; or ops. */
export type EnteredBy = { readonly kind: "client" | "technician"; readonly id: string } | ByOps;

/** Who entered it, as the use keeps it: the client's or the technician's ID, or ops' Access identity. */
const idOf = (by: EnteredBy): string => (by.kind === "ops" ? by.actor.id : by.id);

/** The client's hold, `hold` naming its ID in the query, while its price may change: no order, nothing paid. */
export const unpaidHold = (hold: string): string =>
  `EXISTS (SELECT 1 FROM slot_holds open_hold WHERE open_hold.id = ${hold} AND open_hold.state = 'held'
     AND open_hold.confirmed_at IS NULL AND open_hold.razorpay_order_id IS NULL)`;

/**
 * A visit, `visit` naming its ID in the query, while its price may change: not invoiced, not paid for, no payment link
 * made for it, and not a demo changed into a service its client has agreed to the price of. A refunded payment was a
 * payment. A one visit closed with the client fitted has its price fixed by
 * the close, though a code that left nothing to pay made no link.
 */
export const openVisit = (visit: string): string =>
  `EXISTS (SELECT 1 FROM appointments open_visit WHERE open_visit.id = ${visit} AND open_visit.deleted_at IS NULL
     AND open_visit.books_invoice_id IS NULL AND open_visit.invoice_issued_at IS NULL
     AND open_visit.one_visit IS NOT 'fitted')
   AND NOT EXISTS (SELECT 1 FROM payments paid WHERE paid.appointment_id = ${visit} AND ${visitOwnPayment("paid")}
     AND ${statusIn("paid.status", PAYMENT_TAKEN)})
   AND NOT EXISTS (SELECT 1 FROM payment_links link WHERE link.appointment_id = ${visit} AND link.add_on IS NULL)
   AND NOT EXISTS (SELECT 1 FROM changed_demos changed WHERE changed.appointment_id = ${visit}
     AND changed.agreed_at IS NOT NULL)`;

// ---------------------------------------------------------------------------
// Whether a code applies, and the use that records it
// ---------------------------------------------------------------------------

/** Why a code was refused: one of the policy's reasons, or no such code. Logged, never told. */
export type Refused = CodeRefusal | "unknown";

/** A code entered on a booking: the code it is, or why it does not apply. */
type Checked = { readonly ok: true; readonly code: CodeRow } | { readonly ok: false; readonly reason: Refused };

/**
 * The code a text names, and whether it applies to the booking for this client, its limits read as they stand now.
 * Whether it is switched off or past its last day is read as at `typedAt`: when a code typed on /book was typed
 * (src/domain/money/requested-codes.ts), else now. Every entry point checks here, so a credit the client still holds is
 * spent before any code at each of them.
 */
export async function checkDiscountCode({
  db,
  text,
  booking,
  personId,
  now,
  typedAt = now,
}: {
  db: D1Database;
  text: string;
  booking: CodeBooking;
  personId: string;
  now: Date;
  typedAt?: Date;
}): Promise<Checked> {
  const code = await db
    .prepare(`SELECT ${CODE_COLUMNS} FROM discount_codes c WHERE c.code = ?1`)
    .bind(normalisedCode(text))
    .first<CodeRow>();
  if (code === null) return { ok: false, reason: "unknown" };
  const counted = await db
    .prepare(
      `SELECT COUNT(*) AS uses, COALESCE(SUM(u.person_id = ?2), 0) AS theirs FROM discount_code_uses u
       WHERE u.code_id = ?1 AND ${standing("u", "?3")}`,
    )
    .bind(code.id, personId, now.toISOString())
    .first<{ uses: number; theirs: number }>();
  const state = {
    switchedOff: code.switched_off_at !== null && code.switched_off_at <= typedAt.toISOString(),
    expiresOn: code.expires_on,
    covers: coversOf(code),
    maxUses: code.max_uses,
    uses: counted?.uses ?? 0,
    oncePerClient: code.once_per_client === 1,
    usedByClient: (counted?.theirs ?? 0) > 0,
  };
  const credits = booking.onCredit ? 0 : (await spendableCredits(db, personId, now)).visits;
  const onCredit = booking.onCredit || creditComesFirst(booking.type, credits);
  const refusal = codeRefusal(state, { ...booking, onCredit }, indiaDate(typedAt));
  return refusal === null ? { ok: true, code } : { ok: false, reason: refusal };
}

/** Who entered a use, as it keeps them. */
export interface GivenOnce {
  readonly given_by: GivenBy;
  readonly given_by_id: string;
}

/** A use about to be written. */
interface NewUse {
  readonly id: string;
  readonly codeId: string;
  readonly personId: string;
  readonly holdId: string | null;
  readonly visitId: string | null;
  /** Paise before GST; null while the booking's price is not known. */
  readonly amountOff: number | null;
  readonly by: EnteredBy;
  /** Who had entered it, where staff put back one taken off; left out, `by`. */
  readonly given?: GivenOnce | undefined;
  /** When a code typed on /book was typed, which it is honoured as at; left out, now. */
  readonly typedAt?: Date;
}

/** What must still be true of the booking a use is written on, given its hold's and its visit's IDs in SQL. */
const STILL_OPEN = {
  // The client's hold at the pay step.
  unpaid_hold: (hold: string) => unpaidHold(hold),
  // A one visit's hold, made in the same batch on the site's form or in the app, which nothing has priced yet.
  new_hold: () => "1 = 1",
  // A visit, entered on by the technician or ops.
  open_visit: (_hold: string, visit: string) => openVisit(visit),
} as const;

/**
 * The use, written only while the code is on and within its limits, the booking still open and carrying no other
 * code: each read again as it is written, so two entries at once cannot both take a code's last use. A code typed on
 * /book counts as on if it was on when typed.
 */
export function useStatement(
  db: D1Database,
  use: NewUse,
  onto: keyof typeof STILL_OPEN,
  now: Date,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO discount_code_uses (id, code_id, person_id, hold_id, appointment_id, amount_off, given_by,
         given_by_id, created_at)
       SELECT ?1, c.id, ?3, ?4, ?5, ?6, ?7, ?8, ?9 FROM discount_codes c
       WHERE c.id = ?2 AND (c.switched_off_at IS NULL OR c.switched_off_at > ?10) AND ${STILL_OPEN[onto]("?4", "?5")}
         AND (c.max_uses IS NULL OR c.max_uses > (SELECT COUNT(*) FROM discount_code_uses u
           WHERE u.code_id = c.id AND ${standing("u", "?9")}))
         AND (c.once_per_client = 0 OR NOT EXISTS (SELECT 1 FROM discount_code_uses u
           WHERE u.code_id = c.id AND u.person_id = ?3 AND ${standing("u", "?9")}))
         AND NOT EXISTS (SELECT 1 FROM discount_code_uses u WHERE u.hold_id = ?4 AND u.removed_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM discount_code_uses u WHERE u.appointment_id = ?5 AND u.removed_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM slot_holds h JOIN discount_code_uses u ON u.hold_id = h.id
           WHERE h.appointment_id = ?5 AND u.removed_at IS NULL)`,
    )
    .bind(
      use.id,
      use.codeId,
      use.personId,
      use.holdId,
      use.visitId,
      use.amountOff,
      use.given?.given_by ?? use.by.kind,
      use.given?.given_by_id ?? idOf(use.by),
      now.toISOString(),
      (use.typedAt ?? now).toISOString(),
    );
}

/** What entering a code on a booking came to. */
export type Entered =
  | { readonly kind: "applied"; readonly code: string }
  | { readonly kind: "not_applicable"; readonly reason: Refused | "taken_meanwhile" }
  /** The booking carries a code already: one code per booking. */
  | { readonly kind: "already_discounted" }
  /**
   * Its price is settled: it is paid for, a payment on Checkout's order is under way, its link is made, it is
   * invoiced, or it is gone.
   */
  | { readonly kind: "price_settled" }
  /** The hold ran out of time before the code was entered. */
  | { readonly kind: "expired" }
  | { readonly kind: "not_found" };

/** Applied once its use is written; a use not written lost the code's last use, or the booking, a moment before. */
export async function enteredAs(db: D1Database, useId: string, code: string): Promise<Entered> {
  const row = await db.prepare("SELECT 1 FROM discount_code_uses WHERE id = ?1").bind(useId).first();
  return row === null ? { kind: "not_applicable", reason: "taken_meanwhile" } : { kind: "applied", code };
}

/** What taking a code off came to. */
export type Removed = "removed" | "none" | "price_settled" | "expired" | "not_found";

/** A visit's code, entered on it or on the hold that booked it. */
export interface VisitCode {
  readonly useId: string;
  readonly code: string;
  readonly terms: DiscountTerms;
  /** Paise before GST; null until the visit's price is known. */
  readonly amountOff: number | null;
  readonly givenBy: GivenBy;
}

export async function codeOnVisit(db: D1Database, visitId: string): Promise<VisitCode | null> {
  const row = await db
    .prepare(
      `SELECT u.id, c.code, c.kind, c.value, c.cap, u.amount_off, u.given_by
       FROM discount_code_uses u JOIN discount_codes c ON c.id = u.code_id
       WHERE u.appointment_id = ?1 AND u.removed_at IS NULL
       UNION ALL
       SELECT u.id, c.code, c.kind, c.value, c.cap, u.amount_off, u.given_by
       FROM slot_holds h JOIN discount_code_uses u ON u.hold_id = h.id JOIN discount_codes c ON c.id = u.code_id
       WHERE h.appointment_id = ?1 AND h.state = 'booked' AND u.removed_at IS NULL
       LIMIT 1`,
    )
    .bind(visitId)
    .first<{
      id: string;
      code: string;
      kind: DiscountKind;
      value: number;
      cap: number | null;
      amount_off: number | null;
      given_by: GivenBy;
    }>();
  if (row === null) return null;
  return { useId: row.id, code: row.code, terms: termsOf(row), amountOff: row.amount_off, givenBy: row.given_by };
}

/** A visit's code as a late move carries it to the visit it books in its place. */
interface CarriedCode {
  /** The new visit's price, with the code's discount taken off as it was on the visit moved. */
  readonly price: Price;
  /** The use on the new visit's hold, written in the hold's own batch. */
  readonly useOn: (holdId: string) => D1PreparedStatement;
}

/**
 * The code a visit moved late carries to the new visit booked in its place: the same code and the same discount, written as a use on the new hold whatever the code's limits now say, since
 * no new use is counted. The visit moved is cancelled once the new one is booked, and its use then stands no more.
 * Null for a visit with no code, or whose discount was not yet fixed.
 */
export async function codeToCarry(
  db: D1Database,
  visitId: string,
  price: Price,
  now: Date,
): Promise<CarriedCode | null> {
  const columns = "u.code_id, u.person_id, u.amount_off, u.given_by, u.given_by_id";
  const use = await db
    .prepare(
      `SELECT ${columns} FROM discount_code_uses u WHERE u.appointment_id = ?1 AND u.removed_at IS NULL
       UNION ALL
       SELECT ${columns} FROM slot_holds h JOIN discount_code_uses u ON u.hold_id = h.id
       WHERE h.appointment_id = ?1 AND h.state = 'booked' AND u.removed_at IS NULL
       LIMIT 1`,
    )
    .bind(visitId)
    .first<{
      code_id: string;
      person_id: string;
      amount_off: number | null;
      given_by: GivenBy;
      given_by_id: string;
    }>();
  const took = use?.amount_off ?? null;
  if (use === null || took === null) return null;
  const off = Math.min(took, price.amount_ex_gst);
  return {
    price: discounted(price, off),
    useOn: (holdId) =>
      db
        .prepare(
          `INSERT INTO discount_code_uses (id, code_id, person_id, hold_id, amount_off, given_by, given_by_id,
             created_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
        )
        .bind(
          crypto.randomUUID(),
          use.code_id,
          use.person_id,
          holdId,
          off,
          use.given_by,
          use.given_by_id,
          now.toISOString(),
        ),
  };
}

/** A visit's code as the client's page shows it, and whether ops may still enter or take off one. */
interface ClientVisitCode {
  readonly code: { readonly code: string; readonly amount_off: number | null; readonly given_by: GivenBy } | null;
  /** Not yet paid for, linked or invoiced. */
  readonly open: boolean;
  /** For a one visit, the code the client typed on /book for it; null for none. */
  readonly requested: string | null;
}

/**
 * Every visit of the client's, by its ID, with its code, whether its price is still open, and the code typed on /book
 * for a one visit.
 */
export async function clientVisitCodes(db: D1Database, personId: string): Promise<Map<string, ClientVisitCode>> {
  const [visits, codes] = await Promise.all([
    db
      .prepare(
        `SELECT a.id, (${openVisit("a.id")}) AS open, ${requestedCode("a")} AS requested FROM appointments a
         WHERE a.person_id = ?1 AND a.deleted_at IS NULL`,
      )
      .bind(personId)
      .all<{ id: string; open: number; requested: string | null }>(),
    db
      .prepare(
        `SELECT COALESCE(u.appointment_id, h.appointment_id) AS visit_id, c.code, u.amount_off, u.given_by
         FROM discount_code_uses u JOIN discount_codes c ON c.id = u.code_id
         LEFT JOIN slot_holds h ON h.id = u.hold_id AND h.state = 'booked'
         WHERE u.person_id = ?1 AND u.removed_at IS NULL`,
      )
      .bind(personId)
      .all<{ visit_id: string | null; code: string; amount_off: number | null; given_by: GivenBy }>(),
  ]);
  const codeOf = new Map(
    codes.results.map((row) => [row.visit_id, { code: row.code, amount_off: row.amount_off, given_by: row.given_by }]),
  );
  return new Map(
    visits.results.map((visit) => [
      visit.id,
      { code: codeOf.get(visit.id) ?? null, open: visit.open === 1, requested: visit.requested },
    ]),
  );
}

// ---------------------------------------------------------------------------
// The price a code leaves, at the payment link and the invoice
// ---------------------------------------------------------------------------

/**
 * What an add-on added at a visit costs the client, under the visit's code as read (`codeOnVisit`): nothing where a
 * credit pays for the visit, else its price less the share the code takes off the visit, up to what is left of the
 * code's limit (`limitLeft`). A code of a fixed amount was used on the visit, so takes nothing more.
 */
export function addOnPriceUnder(code: VisitCode | null, withCredit: boolean, price: Price, left: number): Price {
  if (withCredit) return { amount: 0, amount_ex_gst: 0, gst_percent: price.gst_percent };
  if (code?.terms.kind !== "percent") return price;
  return discounted(price, Math.min(left, amountOff(code.terms, price.amount_ex_gst)));
}

/**
 * What a code in percent may still take, in paise before GST, once `taken` is off: its one limit is for the visit and
 * the add-ons added at it together. No end for a code with no limit.
 */
export const limitLeft = (code: VisitCode | null, taken: number): number => {
  const limit = code?.terms.kind === "percent" ? code.terms.cap : null;
  return limit === null ? Infinity : Math.max(0, limit - taken);
};

/** In SQL, what the code's use `use` took off the add-ons added at the visit `visit`, in paise before GST. */
export const takenOffAddOns = (visit: string, use: string): string =>
  `(SELECT COALESCE(SUM(under.listed_amount_ex_gst - under.amount_ex_gst), 0) FROM appointment_add_ons under
     WHERE under.appointment_id = ${visit} AND under.added_from = 'visit' AND under.removed_at IS NULL
       AND under.code_use_id = ${use})`;

/** What the visit's code took off the add-ons added at it so far, in paise before GST; none for a code with no limit. */
export async function takenByAddOns(db: D1Database, visitId: string, code: VisitCode | null): Promise<number> {
  if (code === null || limitLeft(code, 0) === Infinity) return 0;
  const taken = await db
    .prepare(`SELECT ${takenOffAddOns("?1", "?2")} AS taken`)
    .bind(visitId, code.useId)
    .first<number>("taken");
  return taken ?? 0;
}

/**
 * The visit's price with its code taken off, and the statement that fixes what the code took where that was not yet
 * known, to run with whatever charges the price: a one visit's payment link, or its invoice.
 */
export async function priceAfterCode(
  db: D1Database,
  visitId: string,
  price: Price,
): Promise<{
  readonly price: Price;
  readonly off: number;
  readonly fix: D1PreparedStatement[];
  /** The use read, for `codeAsRead`; null for none. */
  readonly useId: string | null;
}> {
  const code = await codeOnVisit(db, visitId);
  if (code === null) return { price, off: 0, fix: [], useId: null };
  const off = code.amountOff ?? amountOff(code.terms, price.amount_ex_gst);
  const fix =
    code.amountOff === null
      ? [
          db
            .prepare("UPDATE discount_code_uses SET amount_off = ?2 WHERE id = ?1 AND amount_off IS NULL")
            .bind(code.useId, off),
        ]
      : [];
  return { price: discounted(price, off), off, fix, useId: code.useId };
}

/**
 * True while the visit's code is still the one read, `visit` and `use` naming the bound parameters for the visit's ID
 * and the use read, or NULL for none: what charges a price is written only while no code went on or came off since.
 */
export const codeAsRead = (visit: string, use: string): string =>
  `(SELECT COUNT(*) FROM discount_code_uses u WHERE u.appointment_id = ${visit} AND u.removed_at IS NULL)
   + (SELECT COUNT(*) FROM slot_holds h JOIN discount_code_uses u ON u.hold_id = h.id
       WHERE h.appointment_id = ${visit} AND h.state = 'booked' AND u.removed_at IS NULL)
   = (CASE WHEN ${use} IS NULL THEN 0 ELSE 1 END)
   AND (${use} IS NULL OR EXISTS (SELECT 1 FROM discount_code_uses u WHERE u.id = ${use} AND u.removed_at IS NULL))`;
