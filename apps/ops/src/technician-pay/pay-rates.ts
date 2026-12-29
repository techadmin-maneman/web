// What a grade is paid for a kind of visit in a city, as the Technician pay page reads it from the rates the API
// answers (docs/decisions/0122-technician-pay-per-visit.md): a city's own rate, else every city's, which stands in.

import type { PutBack } from "@maneman/ui/one-undo";
import { rupees } from "@maneman/web-kit/money";
import { plainDay } from "@maneman/web-kit/plain-date";
import type { PayKind, PayRate, TechnicianPay } from "../api.ts";
import { technicianPay } from "../content/technician-pay.ts";

const copy = technicianPay.rates;

/** One cell of the table: a grade, a kind of visit, and a city, or null for every city. */
export interface RateCell {
  readonly grade: string;
  readonly kind: PayKind;
  readonly city: string | null;
}

/** What a rate or a grade just kept wrote over, as the API answers it: in force on its day, and whether set for that very day. */
export interface Replaced<T> {
  readonly was: T | null;
  readonly on_day: boolean;
}

/**
 * How a rate or a grade just kept is taken back: what it wrote over, set from the same day. Null for a later day that had
 * none, as no route takes a day's line away, and for one that wrote over itself, sent before with its answer lost.
 */
export function datedBack<T extends string | number>(
  replaced: Replaced<T> | undefined,
  kept: {
    readonly today: string;
    readonly from: string;
    readonly sent: T | null;
    readonly send: (value: T | null, from: string) => Promise<string | null>;
  },
): PutBack | null {
  if (replaced === undefined || replaced.was === kept.sent) return null;
  if (kept.from !== kept.today && !replaced.on_day) return null;
  return () => kept.send(replaced.was, kept.from);
}

const isCell = (rate: PayRate, cell: RateCell) =>
  rate.grade_id === cell.grade && rate.kind === cell.kind && rate.city === cell.city;

/** The rate in force on `today` for the cell's own city alone, if one is set. */
const ownRate = (rates: readonly PayRate[], cell: RateCell, today: string) =>
  rates.find((rate) => isCell(rate, cell) && rate.effective_from <= today);

/** What the cell pays today, in words: its own rate, every city's standing in for a city, or null for none. */
function rateNow(pay: TechnicianPay, cell: RateCell): string | null {
  const own = ownRate(pay.rates, cell, pay.today);
  if (own?.amount !== undefined && own.amount !== null) return rupees(own.amount);
  if (cell.city === null) return null;
  const every = ownRate(pay.rates, { ...cell, city: null }, pay.today);
  return every?.amount !== undefined && every.amount !== null ? copy.inherited(rupees(every.amount)) : null;
}

/**
 * The cell in words: what it pays now, then each rate to come; only those to come where it pays none yet, and no
 * line at all where it pays none and none is to come.
 */
export function rateLines(pay: TechnicianPay, cell: RateCell): string[] {
  const now = rateNow(pay, cell);
  const later = ratesLater(pay, cell);
  return now === null ? later : [now, ...later];
}

/** Each rate the cell's own city has set to start later, in words. */
function ratesLater(pay: TechnicianPay, cell: RateCell): string[] {
  return pay.rates
    .filter((rate) => isCell(rate, cell) && rate.effective_from > pay.today)
    .map((rate) =>
      rate.amount === null
        ? copy.laterNone(plainDay(rate.effective_from))
        : copy.later(rupees(rate.amount), plainDay(rate.effective_from)),
    );
}
