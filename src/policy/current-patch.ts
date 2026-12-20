// The hair patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md): how long each type
// lasts, and when Care call before it ends. The types are src/config/patch-kinds.ts's.

import type { PatchKind } from "../config/patch-kinds.ts";
import { addDays, addMonths } from "../lib/india-time.ts";

/** A month, "2026-09". */
export const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;

/** The longest brand kept. */
export const BRAND_MAX_CHARS = 60;

/** The types with a length of their own, worn as our own are; none is said for one nobody can name. */
const WORN_KINDS = ["mono", "french_lace", "silk", "skin", "other"] as const;
export const PATCH_RULE_KEYS = [...WORN_KINDS, "call_days"] as const;
/** How many months each type is worn, and how many days before the month one ends Care call. Ops set them in Settings. */
export type PatchRule = Readonly<Record<(typeof PATCH_RULE_KEYS)[number], number>>;
/** The months alone, as the console works out an end before it is saved. */
export type MonthsWorn = Pick<PatchRule, (typeof WORN_KINDS)[number]>;

export const PATCH_RULE: PatchRule = { mono: 8, french_lace: 6, silk: 6, skin: 4, other: 6, call_days: 14 };

export const monthsWorn = ({ mono, french_lace, silk, skin, other }: PatchRule): MonthsWorn => ({
  mono,
  french_lace,
  silk,
  skin,
  other,
});

/**
 * The month a patch ends, "2027-03", from its type and the month it was fitted; null where either is not
 * known, or the month is only part typed.
 */
export function endsMonth(kind: PatchKind, fittedMonth: string | null, worn: MonthsWorn): string | null {
  if (fittedMonth === null || !MONTH.test(fittedMonth) || kind === "none" || kind === "not_known") return null;
  return addMonths(fittedMonth, worn[kind]);
}

/** India's day the next service falls due; null with no last one known. */
export const nextServiceOn = (lastOn: string | null, everyDays: number): string | null =>
  lastOn === null ? null : addDays(lastOn, everyDays);

/** India's day we call about a patch that ends in a month: "2026-12-18" for January 2027, at 14 days. */
export const callDay = (endsIn: string, callDays: number): string => addDays(`${endsIn}-01`, -callDays);

/** The day that call comes up: the day the patch was recorded, where that was later than it was due. */
export function callUpDay(endsIn: string, callDays: number, recordedOn: string): string {
  const due = callDay(endsIn, callDays);
  return due < recordedOn ? recordedOn : due;
}

/** The last month a patch can end in for its call to be due on a day. */
export const endsForCallOn = (day: string, callDays: number): string => addDays(day, callDays).slice(0, 7);
