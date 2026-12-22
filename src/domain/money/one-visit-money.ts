// What the client app says of the money of a consultation and fit in one visit: before the visit, no price, as none is
// given before the consultation (docs/decisions/0361-prices-after-the-consultation.md), only whether the visit's
// discount code leaves nothing to pay; after it, the payment still owed and the link Razorpay texted.
//
// Before the visit, the code is the one on the visit, or on its hold while it is being booked, or, on a request ops
// have still to book, the one the client typed on /book, which ops honour as typed.

import { indiaDate } from "../../lib/india-time.ts";
import { amountOff, discounted, type DiscountKind, type DiscountTerms } from "../../policy/discount-codes.ts";
import { codeOnVisit } from "./discount-code-uses.ts";
import { termsOf } from "./discount-codes.ts";
import { hairSystemName } from "./payment-links.ts";
import { LINK_KIND } from "./changed-demos.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import type { Price } from "./price-book.ts";
import { offeredProducts } from "../booking/services.ts";

/** What the client is told of a one visit's money before it: its code, and whether that leaves nothing to pay. */
export interface OneVisitPrice {
  /** The code takes the whole price off every hair system offered on the visit's day. */
  readonly covered: boolean;
  /** The discount code on the visit; null for none. */
  readonly code: string | null;
}

/** A discount code on a one visit: its terms, and what it took off once that is fixed. */
interface PricingCode {
  readonly code: string;
  readonly terms: DiscountTerms;
  /** Paise before GST; null until the visit's price is known. */
  readonly amountOff: number | null;
}

interface PricingCodeRow {
  code: string;
  kind: DiscountKind;
  value: number;
  cap: number | null;
  amount_off: number | null;
}

const pricingCodeOf = (row: PricingCodeRow | null): PricingCode | null =>
  row === null ? null : { code: row.code, terms: termsOf(row), amountOff: row.amount_off };

/** A hair system's price, GST included, with the code taken off before GST as the payment link will. */
function afterCode(price: Price, code: PricingCode): number {
  const off = code.amountOff ?? amountOff(code.terms, price.amount_ex_gst);
  return discounted(price, off).amount;
}

/** Whether the code leaves nothing to pay on any hair system offered on the visit's day (India's date). */
async function priceOn(db: D1Database, day: string, code: PricingCode | null): Promise<OneVisitPrice> {
  if (code === null) return { covered: false, code: null };
  const products = await offeredProducts(db, day);
  const covered = products.length > 0 && products.every((product) => afterCode(product.price, code) === 0);
  return { covered, code: code.code };
}

/** A one visit booked, priced with the code on it. */
export async function oneVisitPrice(db: D1Database, visitId: string, day: string): Promise<OneVisitPrice> {
  return priceOn(db, day, await codeOnVisit(db, visitId));
}

/** A one visit being booked, priced with the code entered on its hold on /book. */
export async function heldOneVisitPrice(db: D1Database, holdId: string, day: string): Promise<OneVisitPrice> {
  const code = await db
    .prepare(
      `SELECT c.code, c.kind, c.value, c.cap, u.amount_off
       FROM discount_code_uses u JOIN discount_codes c ON c.id = u.code_id
       WHERE u.hold_id = ?1 AND u.removed_at IS NULL`,
    )
    .bind(holdId)
    .first<PricingCodeRow>();
  return priceOn(db, day, pricingCodeOf(code));
}

/** A one visit asked for on /book while self-serve booking is off, priced with the code typed there; null for none. */
export async function requestedOneVisitPrice(
  db: D1Database,
  day: string,
  typed: string | null,
): Promise<OneVisitPrice> {
  if (typed === null) return priceOn(db, day, null);
  const code = await db
    .prepare("SELECT code, kind, value, cap, NULL AS amount_off FROM discount_codes WHERE code = ?1")
    .bind(typed)
    .first<PricingCodeRow>();
  return priceOn(db, day, pricingCodeOf(code));
}

/** A one visit's payment the client still owes, once fitted, or an advance on the fit sent and not yet paid. */
interface OwedPayment {
  readonly purpose: "visit" | "advance";
  /** The one visit's; null for an advance. */
  readonly visit_id: string | null;
  /** India's date of the visit, or the day an advance was sent. */
  readonly date: string;
  /** In paise, GST included, after any code: what the link asks for. */
  readonly amount: number;
  /** The hair system fitted: "Mane Man Natural hair patch"; an advance's, the one it is towards: "Mane Man Natural". */
  readonly product: string;
  /** The link Razorpay texted; null until it has made one. */
  readonly url: string | null;
}

interface OwedRow {
  appointment_id: string;
  window_start: string;
  amount: number;
  short_url: string | null;
  tier: string;
  product: string | null;
  add_on_name: string | null;
}

function productOf(row: OwedRow): string {
  if (row.add_on_name !== null) return row.add_on_name;
  return row.tier === OWN_PATCH_TIER && row.product !== null ? row.product : hairSystemName(row.product ?? undefined);
}

interface AdvanceOwedRow {
  created_at: string;
  amount: number;
  short_url: string | null;
  product: string;
}

/**
 * The client's payment links not yet paid, the oldest first, then an advance link of theirs still open. One for a
 * service of their own hair patch, or for an add-on agreed on the day, is on Home's card while its visit is under way
 * (../clients/own-patch.ts, ./add-on-links.ts).
 */
export async function owedPayments(db: D1Database, personId: string, now: Date): Promise<OwedPayment[]> {
  const [visits, advance] = await Promise.all([oneVisitsOwed(db, personId), advanceOwed(db, personId, now)]);
  return advance === null ? visits : [...visits, advance];
}

async function oneVisitsOwed(db: D1Database, personId: string): Promise<OwedPayment[]> {
  const { results } = await db
    .prepare(
      `SELECT coalesce(l.appointment_id, l.add_on_appointment_id) AS appointment_id, a.window_start, l.amount,
         l.short_url, l.tier, s.name AS product,
         o.name AS add_on_name
       FROM appointments a JOIN payment_links l ON (l.appointment_id = a.id OR l.add_on_appointment_id = a.id)
       LEFT JOIN services s ON s.kind = ${LINK_KIND} AND s.tier = l.tier
       LEFT JOIN add_ons o ON o.code = l.add_on
       WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.window_start IS NOT NULL AND l.paid_at IS NULL
         AND l.cancelled_at IS NULL
         AND NOT ((l.tier = '${OWN_PATCH_TIER}' OR l.add_on IS NOT NULL) AND ${statusIn("a.status", VISIT_LIVE)})
       ORDER BY l.created_at`,
    )
    .bind(personId)
    .all<OwedRow>();
  return results.map((row) => ({
    purpose: "visit" as const,
    visit_id: row.appointment_id,
    date: indiaDate(new Date(row.window_start)),
    amount: row.amount,
    product: productOf(row),
    url: row.short_url,
  }));
}

/** The client's advance link sent, unpaid and not yet closed; null for none (one at a time). */
async function advanceOwed(db: D1Database, personId: string, now: Date): Promise<OwedPayment | null> {
  const row = await db
    .prepare(
      `SELECT l.created_at, l.amount, l.short_url, COALESCE(s.name, l.tier) AS product
       FROM advance_links l LEFT JOIN services s ON s.kind = 'first_fit' AND s.tier = l.tier
       WHERE l.person_id = ?1 AND l.paid_at IS NULL AND l.refused_at IS NULL AND l.closes_at > ?2
       ORDER BY l.created_at DESC LIMIT 1`,
    )
    .bind(personId, now.toISOString())
    .first<AdvanceOwedRow>();
  if (row === null) return null;
  return {
    purpose: "advance",
    visit_id: null,
    date: indiaDate(new Date(row.created_at)),
    amount: row.amount,
    product: row.product,
    url: row.short_url,
  };
}
