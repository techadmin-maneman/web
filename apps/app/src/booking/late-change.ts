// What changing a visit late costs the client, as the booking and move sheets say it: free until a time, what a move
// or cancel takes once the visit is inside its notice, and whether going on to move it accepts a charge.

import { rupees } from "@maneman/web-kit/money";
import type { Hold, MoveTerms, Price } from "../api.ts";
import { change } from "../content.ts";

/** What going on to the new date says: a free move only picks one, inside the notice or not; any other accepts its cost. */
export const moveButton = (terms: Pick<MoveTerms, "cost">): string =>
  terms.cost === "free" ? change.move.pick : change.move.accept;

/** What a visit moved in place keeps: its payment or its credit. Nothing to say for one that held neither. */
export function carriedOver(moving: MoveTerms): string | null {
  if (moving.credit !== null) return change.move.creditCarriesOver;
  return moving.paid > 0 ? change.move.carriesOver(rupees(moving.paid)) : null;
}

/** A move's terms as its hold has them; the very same object where it costs what they said as the sheet opened. */
export function asHeld(terms: MoveTerms, { move_kind: kind, price, change_notice_hours: hours }: Hold): MoveTerms {
  const inPlace = price.amount > 0 ? "late_fee" : "free";
  const cost = kind === "replace" ? "charged" : inPlace;
  const isSame = cost === terms.cost && (cost !== "late_fee" || price.amount === terms.price.amount);
  return isSame ? terms : { ...terms, cost, price, notice_hours: hours };
}

/** What a change inside the notice takes from the client. */
export type AtStake =
  | { readonly kind: "nothing" }
  | { readonly kind: "credit" }
  | { readonly kind: "late_fee"; readonly fee: Price }
  /** The visit's payment, GST included, which a late change keeps. */
  | { readonly kind: "payment"; readonly paid: number };

const NOTHING: AtStake = { kind: "nothing" };

/**
 * What changing the visit inside its notice would take, as it is sold: its late fee, the credit that pays for it, or
 * its payment. A visit moved in place keeps its own credit or payment, which `moving` says; the hold's price is only
 * what the move costs.
 */
export function atStake(hold: Hold, moving?: MoveTerms): AtStake {
  if (hold.late_change_charge === "nothing") return NOTHING;
  if (hold.late_change_charge === "late_fee") {
    return hold.late_fee === null ? NOTHING : { kind: "late_fee", fee: hold.late_fee };
  }
  const paidWithCredit = moving === undefined ? hold.credit !== null : moving.credit !== null;
  if (paidWithCredit) return { kind: "credit" };
  const paid = moving === undefined ? hold.price.amount : moving.paid;
  return paid === 0 ? NOTHING : { kind: "payment", paid };
}

/** Whether the visit is already inside the notice it is sold under at `now`, by the API's clock. */
export const insideNotice = (hold: Pick<Hold, "free_until">, now: number): boolean =>
  Date.parse(hold.free_until) <= now;
