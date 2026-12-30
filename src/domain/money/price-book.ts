// What things cost, from the price book (migrations/0016_booking.sql): the only
// source of prices for the app. Amounts are in paise.
//
// Ops set every price from the console, each from the date it applies: tomorrow
// at the earliest where one applies today, today for a first (src/policy/prices.ts;
// docs/decisions/0061-ops-editable-inputs.md). A change from a
// new date is a new row; a second change for the same date corrects that date's
// row while it is still to come. What a client was sold never moves with either:
// a hold keeps its price and its late fee, and a payment the split before GST it
// was taken at (docs/decisions/0068-a-paid-hold-is-kept.md).
//
// A service's price is the row whose item is its kind and whose tier is its
// code, so a price is set only for a service the services table holds, and not
// from a day it is retired by. A hair system's is the row under hair_system and
// its stock code; a first fit costs its hair system and its package's service
// visit, so it has no row of its own (docs/decisions/0211-packages.md). The two
// late fees are items of their own, one figure a kind
// (docs/decisions/0085-services-ops-can-edit.md).

import { exGst } from "../../config/gst.ts";
import { PRICE_BOUNDS } from "../../policy/ops-settings.ts";
import { STANDARD_TIER, VISIT_TYPES, type VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { firstPriceDay } from "../../policy/prices.ts";
import { ADD_ON_VISITS, type AddOnItem, type AddOnVisit } from "../../policy/add-ons.ts";
import { isOffered } from "../../policy/services.ts";
import { auditStatementWhen, type AuditActor, type AuditEntry, opsEntry } from "../platform/audit.ts";
import { type PutBack, putBackAsTaken } from "../platform/put-back.ts";
import { serviceOf } from "../booking/services.ts";
import { amountOf, priceFrom, priceInForce, type Price } from "./price-lookup.ts";

/** What the book prices by name: each kind of visit, by its services' tiers, each hair system and the two late fees. */
export const PRICE_ITEMS = [...VISIT_TYPES, "hair_system", "late_fee_first_fit", "late_fee_replacement"] as const;

/**
 * Those, and each add-on (docs/decisions/0431-add-ons.md): its usual price under `add_on:<code>`, the standard tier,
 * and a service's own, where it differs, under `add_on:<code>:<kind>` and that service's tier.
 */
export type PriceItem = (typeof PRICE_ITEMS)[number] | AddOnItem;

/** An add-on item's parts: its code, and the kind of visit a service's own price is for; null for anything else. */
function addOnOf(item: PriceItem): { readonly code: string; readonly kind: AddOnVisit | null } | null {
  if (!item.startsWith("add_on:")) return null;
  const [, code = "", kind] = item.split(":");
  if (kind === undefined) return { code, kind: null };
  const visit = ADD_ON_VISITS.find((each) => each === kind);
  return visit === undefined ? null : { code, kind: visit };
}

export type { Price };

/**
 * The price of an item's tier on a day (India's date, YYYY-MM-DD) in a city: the city's own, else the book's; null
 * when neither has one. A null city reads the book alone.
 */
export async function priceOf(
  db: D1Database,
  item: PriceItem,
  { on, tier, city = null }: { readonly on: string; readonly tier: string; readonly city?: string | null },
): Promise<Price | null> {
  const row = await db
    .prepare(`SELECT ${priceInForce("?1", "?2", "?3", "?4")} AS price`)
    .bind(item, tier, on, city)
    .first<{ price: string | null }>();
  return priceFrom(row?.price ?? null);
}

/** A late fee on a day in a city: one figure a kind, kept under the standard tier. */
export function lateFeeOn(
  db: D1Database,
  item: "late_fee_first_fit" | "late_fee_replacement",
  on: string,
  city: string | null = null,
): Promise<Price | null> {
  return priceOf(db, item, { on, tier: STANDARD_TIER, city });
}

/** One row of the book, as the console lists it. */
export interface PriceRow {
  readonly item: PriceItem;
  readonly tier: string;
  readonly amount_ex_gst: number;
  /** What the client pays, GST included. */
  readonly amount: number;
  readonly gst_percent: number;
  readonly valid_from: string;
  /** The row that applies on the day asked about; the others are spent or still to come. */
  readonly in_force: boolean;
}

/** The whole book, newest first within each item and tier, with the row in force on `on` marked. */
export async function priceBook(db: D1Database, on: string): Promise<PriceRow[]> {
  const { results } = await db
    .prepare(
      `SELECT item, tier, amount_ex_gst, gst_percent, amount_paise AS amount, valid_from FROM price_book
       ORDER BY item, tier, valid_from DESC`,
    )
    .all<Omit<PriceRow, "in_force" | "amount"> & { amount: number | null }>();

  const found = new Set<string>();
  return results.map((row) => {
    const key = `${row.item}/${row.tier}`;
    const inForce = row.valid_from <= on && !found.has(key);
    if (inForce) found.add(key);
    return { ...row, amount: amountOf(row), in_force: inForce };
  });
}

/**
 * Why a price cannot be set: the field, and what that field will take. `retired` where the service it prices is
 * retired by the day it would apply from.
 */
export interface PriceRefusal {
  readonly field: string;
  readonly says: string;
  readonly retired?: true;
}

/** A price as ops set one: what it prices, from when, and what the client pays for it, GST included. */
interface PriceChange {
  readonly item: PriceItem;
  readonly tier: string;
  readonly amount: number;
  readonly gst_percent: number;
  readonly valid_from: string;
}

const isVisit = (item: PriceItem): item is VisitType => VISIT_TYPES.some((type) => type === item);

/**
 * Why this price cannot be set, or null when it can: its figures and its day first (checkPrice), then what it
 * prices. A visit's price is its service's, so the service must be one the table holds and still offered on the
 * day the price applies from; a late fee is one figure a kind, its standard tier's.
 */
export async function priceRefusal(
  db: D1Database,
  price: PriceChange & { readonly city?: string },
  today: string,
): Promise<PriceRefusal | null> {
  // Priced today, in the book or, for a city's own price, in that city: a client may have been quoted it already, so a
  // new figure waits for tomorrow. Only something with no price yet takes one from today.
  const priced = await db
    .prepare(
      `SELECT 1 FROM price_book WHERE item = ?1 AND tier = ?2 AND valid_from <= ?3
       UNION ALL
       SELECT 1 FROM city_prices WHERE item = ?1 AND tier = ?2 AND city = ?4 AND valid_from <= ?3
       LIMIT 1`,
    )
    .bind(price.item, price.tier, today, price.city ?? null)
    .first();
  const figures = checkPrice(price, firstPriceDay(today, priced !== null));
  if (figures !== null) return figures;
  if (price.item === "first_fit") {
    return { field: "item", says: "A first fit costs its hair patch and its service visit. Price those." };
  }
  if (price.item === "replacement") {
    return { field: "item", says: "A replacement costs a new hair patch and its service visit. Price those." };
  }
  if (price.item === "hair_system") return hairSystemRefusal(db, price);
  if (price.item.startsWith("add_on:")) return addOnRefusal(db, price);
  if (!isVisit(price.item)) {
    if (price.tier === STANDARD_TIER) return null;
    return { field: "tier", says: "A late fee has one figure for its kind of visit, the standard tier's." };
  }
  return serviceRefusal(db, price.item, price);
}

/** Why a price for a service cannot be set: no service of that kind and code, or one retired by the day. */
async function serviceRefusal(db: D1Database, kind: VisitType, price: PriceChange): Promise<PriceRefusal | null> {
  const service = await serviceOf(db, kind, price.tier);
  if (service === null) return { field: "tier", says: "No service of that kind has that code. Add the service first." };
  if (!isOffered(service.retired_date, price.valid_from)) {
    return { field: "valid_from", says: "The service is retired by that day.", retired: true };
  }
  return null;
}

/**
 * Why an add-on's price cannot be set: no add-on of that code; its usual price under another tier than the standard;
 * or a service's own for a kind it does not go with or a service the table does not hold.
 */
async function addOnRefusal(db: D1Database, price: PriceChange): Promise<PriceRefusal | null> {
  const parts = addOnOf(price.item);
  const addOn =
    parts === null
      ? null
      : await db
          .prepare(
            `SELECT (SELECT group_concat(v.kind) FROM add_on_visits v WHERE v.add_on = a.code) AS goes_with
             FROM add_ons a WHERE a.code = ?1`,
          )
          .bind(parts.code)
          .first<{ goes_with: string | null }>();
  if (parts === null || addOn === null) return { field: "item", says: "No add-on has that code." };
  if (parts.kind === null) {
    return price.tier === STANDARD_TIER
      ? null
      : { field: "tier", says: "An add-on's usual price is the standard tier's." };
  }
  if (!(addOn.goes_with ?? "").split(",").includes(parts.kind))
    return { field: "item", says: "The add-on does not go with that kind of visit." };
  return serviceRefusal(db, parts.kind, price);
}

/** Why a hair system's price cannot be set: no such stock code, or one retired by the day it would apply from. */
async function hairSystemRefusal(db: D1Database, price: PriceChange): Promise<PriceRefusal | null> {
  const held = await db
    .prepare("SELECT c.retired_date FROM hair_systems h JOIN consumables c ON c.code = h.code WHERE h.code = ?1")
    .bind(price.tier)
    .first<{ retired_date: string | null }>();
  if (held === null) return { field: "tier", says: "No hair patch has that code." };
  if (!isOffered(held.retired_date, price.valid_from)) {
    return { field: "valid_from", says: "The hair patch is retired by that day.", retired: true };
  }
  return null;
}

/** Why a price's figures or day cannot be set, or null: in bounds, whole rupees, and from `firstDay` at the earliest. */
export function checkPrice(
  price: { readonly amount: number; readonly gst_percent: number; readonly valid_from: string },
  firstDay: string,
): PriceRefusal | null {
  const { minPaise, maxPaise, minGstPercent, maxGstPercent } = PRICE_BOUNDS;
  if (!Number.isInteger(price.amount) || price.amount < minPaise || price.amount > maxPaise) {
    return { field: "amount", says: `A price runs from 0 to ${String(maxPaise / 100_000)} lakh rupees.` };
  }
  if (price.amount % 100 !== 0) return { field: "amount", says: "A price is in whole rupees." };
  if (!Number.isInteger(price.gst_percent) || price.gst_percent < minGstPercent || price.gst_percent > maxGstPercent) {
    return {
      field: "gst_percent",
      says: `GST is a whole percentage from ${String(minGstPercent)} to ${String(maxGstPercent)}.`,
    };
  }
  if (price.valid_from < firstDay) {
    return { field: "valid_from", says: "A price applies from today where there is none yet, else from tomorrow." };
  }
  return null;
}

/** A row of the book, named by what it prices and the day it applies from. */
interface PriceRowKey {
  readonly item: PriceItem;
  readonly tier: string;
  readonly valid_from: string;
}

/** Who changed a price, for the audit entries written with it. */
interface PriceWrite {
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/** A row's figures; `amount` is empty on a row set before prices were set with their GST. */
export interface HeldPrice {
  readonly amount_ex_gst: number;
  readonly gst_percent: number;
  readonly amount: number | null;
}

/** What a client pays from a day, GST included, and the GST in it. */
interface Figures {
  readonly amount: number;
  readonly gst_percent: number;
}

const heldOn = (db: D1Database, row: PriceRowKey) =>
  db
    .prepare(
      "SELECT amount_ex_gst, gst_percent, amount_paise AS amount FROM price_book WHERE item = ?1 AND tier = ?2 AND valid_from = ?3",
    )
    .bind(row.item, row.tier, row.valid_from);

/**
 * A row still to come, and what it holds; "not_found" or "not_to_come" where it cannot be taken back. With `holds`, a row
 * that holds other figures is one somebody else has set since, so the one asked for is not there.
 */
async function toTakeBack(
  db: D1Database,
  row: PriceRowKey & { readonly holds?: Figures | undefined },
  today: string,
): Promise<HeldPrice | "not_found" | "not_to_come"> {
  const held = await heldOn(db, row).first<HeldPrice>();
  if (held === null) return "not_found";
  const { holds } = row;
  if (holds !== undefined && (amountOf(held) !== holds.amount || held.gst_percent !== holds.gst_percent)) {
    return "not_found";
  }
  return row.valid_from <= today ? "not_to_come" : held;
}

/** Holds where the statement before it in the batch changed its one row, so each hangs on the first. */
const LANDED = { sql: "changes() = 1", binds: [] } as const;

/**
 * Taking a row back: the delete, of the row as it was read alone, then its audit entry, holding what it would have been.
 * A price somebody else set between the read and the write stays, and the batch then writes nothing.
 */
function takingBack(db: D1Database, row: PriceRowKey, held: HeldPrice, write: PriceWrite): D1PreparedStatement[] {
  const entry: AuditEntry = {
    surface: "ops",
    actor: write.actor,
    action: "price.withdraw",
    subject: { kind: "price", id: `${row.item}/${row.tier}` },
    requestId: write.requestId,
    detail: {
      amount: amountOf(held),
      gst_percent: held.gst_percent,
      valid_from: row.valid_from,
    },
  };
  return [
    db
      .prepare(
        `DELETE FROM price_book WHERE item = ?1 AND tier = ?2 AND valid_from = ?3
         AND amount_ex_gst = ?4 AND gst_percent = ?5 AND amount_paise IS ?6`,
      )
      .bind(row.item, row.tier, row.valid_from, held.amount_ex_gst, held.gst_percent, held.amount),
    auditStatementWhen(db, entry, write.now, LANDED),
  ];
}

/**
 * Setting a price: its audit entry, from what the item costs today, then the row. A second write for the same day
 * corrects that day's figure rather than adding a row beside it. Exported for a batch that does more: an add-on added
 * with its first price. `when` holds it to what stands before it in the batch.
 */
export async function setting(
  db: D1Database,
  price: PriceChange,
  write: PriceWrite,
  when: Parameters<typeof auditStatementWhen>[3] = { sql: "true", binds: [] },
): Promise<D1PreparedStatement[]> {
  const was = await priceOf(db, price.item, { on: indiaDate(write.now), tier: price.tier });
  const entry: AuditEntry = {
    surface: "ops",
    actor: write.actor,
    action: "price.set",
    subject: { kind: "price", id: `${price.item}/${price.tier}` },
    requestId: write.requestId,
    detail: {
      from: was?.amount ?? null,
      to: price.amount,
      gst_percent: price.gst_percent,
      valid_from: price.valid_from,
    },
  };
  return [
    auditStatementWhen(db, entry, write.now, when),
    db
      .prepare(
        `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, amount_paise, valid_from)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE changes() = 1
         ON CONFLICT (item, tier, valid_from) DO UPDATE SET
           amount_ex_gst = excluded.amount_ex_gst, gst_percent = excluded.gst_percent, amount_paise = excluded.amount_paise`,
      )
      .bind(
        price.item,
        price.tier,
        exGst(price.amount, price.gst_percent),
        price.gst_percent,
        price.amount,
        price.valid_from,
      ),
  ];
}

/**
 * Takes back a price still to come, with its audit entry in the same batch.
 * Only a row that applies after today can go: the one in force and every spent
 * one may already stand on an invoice, and a hold keeps the figure it was
 * quoted in any case. What it took is answered, for its Undo.
 */
export async function withdrawPrice(
  db: D1Database,
  input: PriceWrite & { readonly row: PriceRowKey & { readonly holds?: Figures | undefined } },
): Promise<PriceTaken | "not_found" | "not_to_come"> {
  const held = await toTakeBack(db, input.row, indiaDate(input.now));
  if (typeof held === "string") return held;
  const { item, tier, valid_from } = input.row;
  const [gone, , next] = await db.batch<{ before: string | null }>([
    ...takingBack(db, input.row, held, input),
    dayBefore(db, "price_book", [item, tier], valid_from),
  ]);
  if (gone?.meta.changes !== 1) return "not_found";
  const before = next?.results[0]?.before ?? null;
  return { item, tier, valid_from, amount: amountOf(held), gst_percent: held.gst_percent, before };
}

/** A price still to come as it was taken back, with the day of the price next before it, which goes on in its place. */
export type PriceTaken = PriceChange & { readonly before: string | null };

/** What names a price's days in each table of them. */
const DAYS_OF = {
  price_book: "item = ?1 AND tier = ?2",
  city_prices: "item = ?1 AND tier = ?2 AND city = ?3",
} as const;

/** The day of the price next before one of the day given; `of` is what names its days. */
export const dayBefore = (db: D1Database, table: keyof typeof DAYS_OF, of: readonly string[], day: string) =>
  db
    .prepare(
      `SELECT MAX(valid_from) AS before FROM ${table} WHERE ${DAYS_OF[table]} AND valid_from < ?${String(of.length + 1)}`,
    )
    .bind(...of, day);

/**
 * A price taken back, set again as it was: while its day is still to come and holds none, and the price next before it
 * is still that of the same day, as a day set between since would end where this one begins.
 */
export function putBackPrice(
  db: D1Database,
  back: { readonly city: string | null; readonly price: PriceTaken; readonly entry: AuditEntry; readonly now: Date },
): Promise<PutBack> {
  const { city, price, entry, now } = back;
  const table = city === null ? "price_book" : "city_prices";
  const exact = [price.valid_from, exGst(price.amount, price.gst_percent), price.gst_percent, price.amount];
  // Always bound, so each table's statement counts its figures from the same place.
  const binds = [price.item, price.tier, city, ...exact];
  const which = `${DAYS_OF[table]} AND ?3 IS ?3`;
  return putBackAsTaken(db, {
    update: db
      .prepare(
        `INSERT INTO ${table} (item, tier, ${city === null ? "" : "city, "}valid_from, amount_ex_gst, gst_percent, amount_paise)
         SELECT ?1, ?2, ${city === null ? "" : "?3, "}?4, ?5, ?6, ?7
          WHERE ?4 > ?8 AND (SELECT MAX(valid_from) FROM ${table} WHERE ${which} AND valid_from < ?4) IS ?9
         ON CONFLICT DO NOTHING`,
      )
      .bind(...binds, indiaDate(now), price.before),
    stands: db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM ${table} WHERE ${which} AND valid_from = ?4 AND amount_ex_gst = ?5
           AND gst_percent = ?6 AND amount_paise = ?7) AS same`,
      )
      .bind(...binds),
    entry,
    now,
  });
}

/** A price of the book taken back, set again by its Undo. */
export async function undoPriceWithdrawal(
  db: D1Database,
  input: PriceWrite & { readonly price: PriceTaken },
): Promise<PutBack> {
  const { price, now } = input;
  const was = await priceOf(db, price.item, { on: indiaDate(now), tier: price.tier });
  const entry = opsEntry(
    input,
    "price.set",
    { kind: "price", id: `${price.item}/${price.tier}` },
    {
      from: was?.amount ?? null,
      to: price.amount,
      gst_percent: price.gst_percent,
      valid_from: price.valid_from,
    },
  );
  return putBackPrice(db, { city: null, price, entry, now });
}

/**
 * Writes a price from a date, with its audit entry in the same batch: a change
 * that is not recorded does not happen (ADR 0031). Answers the price of that very
 * day it wrote over, read in the batch too, or null, so an Undo can set it again.
 */
export async function setPrice(
  db: D1Database,
  input: PriceWrite & { readonly price: PriceChange },
): Promise<Figures | null> {
  const [before] = await db.batch<HeldPrice>([heldOn(db, input.price), ...(await setting(db, input.price, input))]);
  const held = before?.results[0];
  return held === undefined ? null : { amount: amountOf(held), gst_percent: held.gst_percent };
}

/**
 * Corrects a price still to come: takes its row back and sets the one that replaces it, from the same day or
 * another, in one batch, so the book never stands between the two. Each is audited as it would be alone. The row
 * in force and every spent one stay, as they do for withdrawPrice.
 */
export async function correctPrice(
  db: D1Database,
  input: PriceWrite & {
    readonly was: PriceRowKey & { readonly holds?: Figures | undefined };
    readonly price: PriceChange;
  },
): Promise<"corrected" | "not_found" | "not_to_come"> {
  const held = await toTakeBack(db, input.was, indiaDate(input.now));
  if (typeof held === "string") return held;
  const replacing = await setting(db, input.price, input, LANDED);
  const [gone] = await db.batch([...takingBack(db, input.was, held, input), ...replacing]);
  return gone?.meta.changes === 1 ? "corrected" : "not_found";
}
