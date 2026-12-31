// What the client's booking and change routes share: the days and the service a client may book, the terms a move
// of one of the client's visits is sold under, and starting to pay for a hold.

import type { AddressRefusal } from "../domain/booking/visit-address.ts";
import { shortDate } from "@maneman/web-kit/dates";
import type { Context } from "hono";
import { isAFitting, ONE_VISIT_NAME, type VisitType, VISIT_TYPE_NAMES } from "../config/visit-types.ts";
import { bookableTypes } from "../domain/booking/availability.ts";
import { startBooking } from "../domain/booking/bookings.ts";
import { checkoutHold } from "../domain/booking/holds.ts";
import type { Moving } from "../domain/booking/occupancy.ts";
import { bookableService } from "../domain/booking/bookable-service.ts";
import { addOnMinutesOf } from "../domain/booking/add-ons.ts";
import { bookedLength } from "../policy/visit-length.ts";
import { oneVisitOn } from "../domain/booking/site-visit.ts";
import { type PricedService, offeredProducts, serviceOf } from "../domain/booking/services.ts";
import { type Price, lateFeeOn } from "../domain/money/price-book.ts";
import type { OpsInputs } from "../domain/platform/ops-settings.ts";
import { bookableDays } from "../domain/visits/next-visit.ts";
import { madeToOrder, stockFitsFrom } from "../domain/inventory/stock-gap.ts";
import { indiaDate } from "../lib/india-time.ts";
import {
  type ChangeableVisit,
  type ChangeTerms,
  changeableVisit,
  changeTerms,
  termsInForce,
} from "../domain/visits/visit-changes.ts";
import { type SoldTerms, LATE_FEES } from "../policy/moving-a-visit.ts";
import { ONE_VISIT_TERMS } from "../policy/one-visit.ts";
import { bookHold } from "./book-hold.ts";
import { tasksBefore } from "./task-board.ts";
import type { AppEnv } from "./context.ts";
import { errorBody, refuse } from "./errors.ts";
import { opsInputs } from "./ops-inputs.ts";
import { packageWanted } from "../domain/clients/client-package.ts";
import { pricedFor } from "../domain/booking/client-prices.ts";
import { cityOfPerson } from "../domain/cities/cities.ts";
import { currentAddress } from "../domain/clients/profile.ts";
import { isServed } from "../domain/clients/service-area.ts";

/**
 * The terms for moving one of the client's visits of this type now, and the visit as a move sees it; null if it
 * can no longer be moved in the app. A visit with no technician yet is ops' to move.
 */
export async function moveTermsFor({
  c,
  personId,
  visitId,
  type,
  on,
}: {
  c: Context<AppEnv>;
  personId: string;
  visitId: string;
  type: VisitType | null;
  on?: string;
}): Promise<{ terms: ChangeTerms; moving: Moving } | null> {
  const now = c.var.deps.now();
  const visit = await changeableVisit(c.env.DB, personId, { id: visitId }, now);
  if (visit === null || (type !== null && visit.type !== type) || visit.technicianId === null) return null;
  const inForce = termsInForce(await opsInputs(c), visit.type);
  return {
    terms: await changeTerms({ db: c.env.DB, visit, now, inForce, on }),
    moving: { visitId: visit.id, technicianId: visit.technicianId },
  };
}

/** How often paying is started while a discount code goes on or comes off beside it. */
const CHECKOUT_TRIES = 2;

/**
 * The hold's booking started, with what Checkout names it by. An order a code took off the hold as this was asked is
 * never answered with, since a payment on it books nothing: it is started again, for the price the hold has now.
 */
async function startedOnItsOrder(c: Context<AppEnv>, holdId: string, personId: string) {
  // Confirmed as of when they pressed it: of two moves of one visit the last asked for stands (../domain/booking/move-in-place.ts).
  const basis = { db: c.env.DB, payments: c.var.deps.payments, now: c.var.cameAt };
  for (let tries = 0; tries < CHECKOUT_TRIES; tries += 1) {
    const started = await startBooking(basis, holdId, personId);
    if (started === null || started.kind === "free") return started;
    const row = await checkoutHold(c.env.DB, holdId);
    if (row?.razorpay_order_id === started.orderId) return { ...started, row };
  }
  return null;
}

/** Starts paying for a live hold: what Checkout opens with, or null for one that is free and sent to be booked. */
export async function startCheckout(c: Context<AppEnv>, holdId: string, personId: string) {
  const recordExits = await tasksBefore(c, { person: personId, how: "visit_booked", by: "client" });
  const started = await startedOnItsOrder(c, holdId, personId);
  if (started === null) return null;
  if (started.kind === "free") {
    await bookHold(c, holdId);
    await recordExits();
    return { hold_id: holdId, checkout: null };
  }
  const { row } = started;
  // "Mane Man Natural · Sat 3 Oct", or "Moving your visit to Sat 3 Oct".
  const day = shortDate(row.date);
  const name = row.service_name ?? VISIT_TYPE_NAMES[row.type];
  const description = row.move_kind === "move" ? `Moving your visit to ${day}` : `${name} · ${day}`;
  return {
    hold_id: holdId,
    checkout: {
      key_id: c.var.config.settings.razorpay?.keyId ?? "",
      order_id: started.orderId,
      amount: started.amount,
      currency: "INR" as const,
      name: "Mane Man",
      description,
      prefill: { name: row.name, contact: row.mobile_e164 },
    },
  };
}

/** The days this client may book a visit of this type on, by the figures ops set (src/domain/visits/next-visit.ts). */
export const rangeFor = async (c: Context<AppEnv>, personId: string, type: VisitType) =>
  bookableDays({ db: c.env.DB, personId, type, now: c.var.deps.now(), days: (await opsInputs(c)).nextVisitDays });

/**
 * The days a visit sold as `sold` may be booked on: a replacement's open no sooner than a fit may use the hair system
 * of the package it is sold as, where none is in stock or on its way.
 */
export async function stockedRange(
  c: Context<AppEnv>,
  personId: string,
  sold: { readonly type: VisitType; readonly tier: string | null },
  range: { readonly opens: string; readonly last: string },
): Promise<{ readonly opens: string; readonly last: string }> {
  if (sold.type !== "replacement") return range;
  const today = indiaDate(c.var.deps.now());
  const fits = await stockFitsFrom(c.env.DB, { personId, product: sold.tier, today });
  return fits === null || fits <= range.opens ? range : { ...range, opens: fits };
}
/**
 * The service a client may book, offered that day with its price then: of a kind they may book now, the tier named,
 * or the kind's standard one where they name none. Else why not: made_to_order for a fit whose hair system no stock
 * code is made to the client's size, which ops order and book on WhatsApp; no_product for a first fit on a day the
 * console offers no hair system; not_bookable for anything else. A consultation and fit in one visit is offered to
 * a client who may book a consultation, held as `oneVisitOn` holds it.
 */
export async function bookable(
  c: Context<AppEnv>,
  personId: string,
  wanted: { readonly type: VisitType; readonly tier: string | undefined; readonly oneVisit?: boolean },
  on: string,
): Promise<PricedService | "made_to_order" | "no_product" | "not_bookable"> {
  const db = c.env.DB;
  if (wanted.oneVisit === true) {
    const [types, city] = await Promise.all([
      bookableTypes(db, personId, c.var.deps.now()),
      cityOfPerson(db, personId),
    ]);
    if (wanted.type !== "first_fit" || !types.includes("consultation")) return "not_bookable";
    return (await oneVisitOn(db, { date: on, city })) ?? "no_product";
  }
  const [onPackage, city] = await Promise.all([
    packageWanted(db, { kind: wanted.type, tier: wanted.tier, personId }),
    cityOfPerson(db, personId),
  ]);
  const [types, service] = await Promise.all([
    bookableTypes(db, personId, c.var.deps.now()),
    bookableService(db, { kind: wanted.type, tier: wanted.tier, on, onPackage, city, personId }),
  ]);
  if (!types.includes(wanted.type)) return "not_bookable";
  if (service !== null) {
    if (isAFitting(wanted.type) && (await madeToOrder(db, personId, service.tier))) return "made_to_order";
    return (await pricedFor(db, [service], { personId, on, city }))[0] ?? service;
  }
  const noProduct = wanted.type === "first_fit" && (await offeredProducts(db, on, city)).length === 0;
  return noProduct ? "no_product" : "not_bookable";
}

/**
 * A visit `bookable` refused, answered with its reason; for a hair system made to order, which is ordered only for an
 * address we come to, the address's own refusal is said first.
 */
export async function notOffered(
  c: Context<AppEnv>,
  why: Exclude<Awaited<ReturnType<typeof bookable>>, PricedService>,
  address: AddressRefusal | (() => Promise<AddressRefusal>),
) {
  if (why === "made_to_order") {
    const first = typeof address === "function" ? await address() : address;
    if (first !== null) return refuse(c, first);
  }
  return c.json(errorBody(why, c.var.requestId), 422);
}

/** Whether the client's address is in a pincode we do not come to; false while they have given none. */
export async function addressOutsideArea(db: D1Database, personId: string): Promise<boolean> {
  const address = await currentAddress(db, personId);
  if (address === null) return false;
  return !(await isServed(db, address.pincode));
}

/**
 * A moved visit's own service, by its name as it is now, with the length the visit keeps. A charged move books the
 * service alone, its add-ons staying with the visit it replaces, so its new visit is that much shorter.
 */
export async function movedService(
  c: Context<AppEnv>,
  terms: { readonly visit: ChangeableVisit; readonly move: { readonly cost: string } },
) {
  const { visit } = terms;
  const [service, addOnMinutes] = await Promise.all([
    serviceOf(c.env.DB, visit.type, visit.tier),
    terms.move.cost === "charged" ? addOnMinutesOf(c.env.DB, visit.id) : 0,
  ]);
  // A consultation and fit names no hair system until the client chooses one at the visit.
  const name = visit.oneVisit ? ONE_VISIT_NAME : (service?.name ?? VISIT_TYPE_NAMES[visit.type]);
  const minutes =
    addOnMinutes === 0 ? visit.minutes : bookedLength(service?.minutes ?? 0, visit.minutes - addOnMinutes);
  return { tier: visit.tier, name, minutes };
}

/**
 * What a hold is sold under: a move in place carries the moved visit's own terms and late fee to its new time, since
 * it is the same visit, sold once; any other hold, a new booking or a charged move's new visit, is sold under the
 * terms in force and its kind's late fee on its day (docs/decisions/0088-every-policy-in-the-console.md). A
 * consultation and fit in one visit is sold as the site sells it, under its own terms with no late fee.
 */
export async function soldAs(
  c: Context<AppEnv>,
  hold: {
    type: VisitType;
    date: string;
    move: ChangeTerms | null;
    kind: "move" | "replace" | null;
    personId: string;
    oneVisit?: boolean;
  },
  inputs: OpsInputs,
): Promise<{ terms: SoldTerms; lateFee: Price | null }> {
  if (hold.oneVisit === true) return { terms: ONE_VISIT_TERMS, lateFee: null };
  if (hold.move !== null && hold.kind === "move") return { terms: hold.move.sold, lateFee: hold.move.lateFee };
  const lateFeeItem = LATE_FEES[hold.type];
  return {
    terms: termsInForce(inputs, hold.type),
    lateFee:
      lateFeeItem === undefined
        ? null
        : await lateFeeOn(c.env.DB, lateFeeItem, hold.date, await cityOfPerson(c.env.DB, hold.personId)),
  };
}
